-- 0232: الإشعارات تروح لجوجل على طول، وExpo يخرج من سكة الإرسال.
--
-- المشكلة اللي ظهرت: Expo كان بيرد 200 على كل رسالة، وفي نفس الرد بيقول
-- InvalidCredentials لأن مشروع Expo مالوش بيانات FCM للموبايل بتاعنا. يعني
-- الرسالة كانت بتتقبل وتضيع، والدنيا كلها شكلها سليمة. محل ما يوصلهوش إشعار
-- بيخسر الأوردر على المؤقت، فالضرر مش رفاهية.
--
-- الحل: الدالة `push-fcm` (Supabase Edge Function) بتكلم FCM v1 بمفتاح الخدمة
-- اللي في أسرار الدالة، والداتابيز بتناديها. مفيش مفتاح هنا ولا في الريبو.
--
-- اللي بيتغيّر في الداتابيز:
--   ١) جدول push_delivery_log — كل محاولة إرسال بتتكتب بنتيجتها. الفشل الساكت
--      هو المرض اللي احنا فيه، فمفيش إرسال من غير سطر.
--   ٢) _fcm_send(...) — بتقرا سر الدالة من الـvault وبتبعت الطلب بـpg_net.
--   ٣) _notify — نفس الواجهة بالحرف ونفس الرسايل، والقناة بس اتغيّرت.
--
-- السر push_function_secret بيتعمل في الـvault بأمر منفصل، مش هنا.

-- ── ١) سجل الإرسال ─────────────────────────────────────────────────────────
create table if not exists public.push_delivery_log (
    id            bigserial primary key,
    created_at    timestamptz not null default now(),
    profile_id    uuid,
    token_tail    text,
    ok            boolean not null,
    http_status   integer,
    error_code    text,
    error_message text,
    title         text,
    body          text
);

create index if not exists push_delivery_log_created_idx on public.push_delivery_log (created_at desc);
create index if not exists push_delivery_log_failed_idx on public.push_delivery_log (created_at desc) where not ok;

alter table public.push_delivery_log enable row level security;

-- الأوبس بس هي اللي تقرا. الكتابة من الدالة بمفتاح الخدمة، وده بيتخطى RLS.
drop policy if exists push_delivery_log_ops_read on public.push_delivery_log;
create policy push_delivery_log_ops_read on public.push_delivery_log
    for select using (public.is_ops());

comment on table public.push_delivery_log is
    'كل محاولة إرسال إشعار: نجحت ولا لأ، وليه. عشان فشل الإشعار يبان لحد، مش يختفي.';

-- ── ٢) الإرسال ─────────────────────────────────────────────────────────────
create or replace function public._fcm_send(
    p_profiles uuid[],
    p_title    text,
    p_body     text,
    p_data     jsonb default '{}'::jsonb
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_secret text;
    v_req    bigint;
begin
    if p_profiles is null or array_length(p_profiles, 1) is null then
        return null;
    end if;

    select decrypted_secret into v_secret
      from vault.decrypted_secrets
     where name = 'push_function_secret'
     limit 1;

    -- مفيش سر = مفيش إرسال. بنسجّل المحاولة بدل ما نسيبها تختفي.
    if v_secret is null then
        insert into public.push_delivery_log (profile_id, ok, error_code, error_message, title, body)
        values (p_profiles[1], false, 'NO_FUNCTION_SECRET', 'push_function_secret is missing from the vault', p_title, p_body);
        return null;
    end if;

    select net.http_post(
        url := 'https://jgodjcugfzwrxhunvwof.supabase.co/functions/v1/push-fcm',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-push-secret', v_secret
        ),
        body := jsonb_build_object(
            'profiles', to_jsonb(p_profiles),
            'title', p_title,
            'body', p_body,
            'data', coalesce(p_data, '{}'::jsonb),
            'channel', 'orders'
        ),
        timeout_milliseconds := 8000
    ) into v_req;

    return v_req;
exception
    when others then
        -- إشعار ما يفشلش أوردر، بس الفشل بيتكتب.
        insert into public.push_delivery_log (profile_id, ok, error_code, error_message, title, body)
        values (p_profiles[1], false, 'SEND_EXCEPTION', sqlerrm, p_title, p_body);
        return null;
end
$function$;

comment on function public._fcm_send(uuid[], text, text, jsonb) is
    'بتبعت إشعار لجوجل عن طريق الدالة push-fcm. كل محاولة بتتسجل في push_delivery_log.';

-- ── ٣) _notify: نفس الواجهة، قناة جديدة ────────────────────────────────────
create or replace function public._notify(
    p_kind     text,
    p_order_id uuid,
    p_status   text default null,
    p_shop_id  uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_order public.orders;
    v_ids   uuid[];
    v_title text;
    v_body  text;
begin
    select * into v_order from public.orders where id = p_order_id;
    if v_order.id is null then return; end if;

    if p_kind = 'placed' then
        -- المحل صاحب السطر هو اللي بيسمع، وقت ما السطر بتاعه يتكتب.
        -- المحل المقفول لازم يعرف برضه إن فيه أوردر مستني، بس مش كل شوية
        -- ومش بالليل. إشعار المحل المفتوح زي ما هو.
        if exists (select 1 from public.shops s where s.id = p_shop_id and not s.is_open) then
            select array_agg(distinct sm.profile_id) into v_ids
              from public.shop_members sm
             where sm.shop_id = p_shop_id
               and public._nudge_allowed(sm.profile_id, 'shop');
            if v_ids is not null and array_length(v_ids, 1) is not null then
                insert into public.availability_nudges (target_profile_id, shop_id, order_id, kind)
                select unnest(v_ids), p_shop_id, v_order.id, 'shop';
            end if;
            v_title := 'أوردر مستني والمحل مقفول';
            v_body  := format('أوردر #%s · افتح المحل عشان يوصلك', v_order.code);
        else
            select array_agg(distinct sm.profile_id) into v_ids
              from public.shop_members sm
             where sm.shop_id = p_shop_id;
            v_title := 'أوردر جديد';
            v_body  := format('أوردر #%s · %s جنيه', v_order.code, v_order.total_cents / 100);
        end if;

    elsif p_status = 'ready' then
        -- الأوردر بقى جاهز ومستني مندوب. مش «باسكت جديد»: المندوب شافه وقت ما
        -- المحل قبل، فالتاني لازم يقول حاجة جديدة — إنه جاهز للاستلام.
        -- ولو حد ماسك الأوردر خلاص، مفيش أي إشعار: مش محتاج تحريض على حاجة
        -- معاه أصلاً.
        if v_order.courier_id is not null then return; end if;
        select array_agg(profile_id) into v_ids
          from public.couriers
         where is_available and not is_suspended and review_status = 'approved';
        v_title := 'أوردر جاهز للاستلام';
        v_body  := format('#%s · %s جنيه ليك · مستني مندوب', v_order.code, v_order.delivery_fee_cents / 100);

    elsif p_status = 'assigned' and v_order.courier_id is not null then
        v_ids   := array[v_order.courier_id, v_order.customer_id];
        v_title := 'باسكت اتسند';
        v_body  := format('#%s · %s جنيه ليك', v_order.code, v_order.delivery_fee_cents / 100);

    elsif p_status = 'picking_up' then
        -- لو مفيش وقفة لسه مستنية، خلاص مفيش خبر جديد يستاهل بوش تاني:
        -- «في الطريق إليك» اللي جاية بعدها هي الخبر الحقيقي.
        if not exists (
            select 1 from public.order_shops os
             where os.order_id = v_order.id
               and os.picked_up_at is null
               and os.status not in ('dropped', 'rejected')) then
            return;
        end if;
        v_ids   := array[v_order.customer_id];
        v_title := format('أوردر #%s', v_order.code);
        v_body  := 'حالة الأوردر: المندوب بيستلم';

    else
        v_ids   := array[v_order.customer_id];
        v_title := format('أوردر #%s', v_order.code);
        v_body  := 'حالة الأوردر: ' || coalesce(
            case p_status
                when 'confirmed'  then 'اتأكد'
                when 'ready'      then 'جاهز'
                when 'picking_up' then 'المندوب بيستلم'
                when 'delivering' then 'المندوب في الطريق إليك'
                when 'delivered'  then 'اتسلّم'
                when 'failed'     then 'فشل'
                when 'cancelled'  then 'اتلغى'
                else p_status
            end, p_status);
    end if;

    if v_ids is null or array_length(v_ids, 1) is null then return; end if;

    -- القناة بقت جوجل. نفس اللي كان بيتبعت لـExpo بالحرف، بس من غير وسيط
    -- بيرد 200 وبعدين ما يوصّلش.
    perform public._fcm_send(v_ids, v_title, v_body, jsonb_build_object('order_id', v_order.id));
end
$function$;
