-- 0207: أربع حاجات كانت ناقصة في التشغيل:
--   ١) التوزيع كان بيبعت لكل المناديب المتاحين في البلد كلها، مش لأقربهم.
--   ٢) الإلغاء الآلي (الكورن) كان بيقفل الأوردر من غير ما يرجّع فلوس المحل.
--   ٣) مفيش مهلة لحالات confirmed / assigned / picking_up / delivering، فأي أوردر
--      بيتعلق فيها بيفضل مفتوح للأبد.
--   ٤) courier_locations مش منشورة على الريالتايم، فالعميل مش بيشوف المندوب بيتحرك.
--
-- كل ده إضافي: مفيش جدول اتغيّر شكله، ومفيش صف اتلمس. الدوال بتتبدّل بنسخة
-- بتعمل نفس اللي كانت بتعمله وزيادة.

-- ── ١) أقرب مندوب ────────────────────────────────────────────────────────────
create extension if not exists cube;
create extension if not exists earthdistance;

-- الفهرس ده اللي بيخلّي «مين أقرب مندوب» سؤال بملّي ثانية بدل ما يقرا كل
-- المناديب. بيتبني على نفس التعبير اللي بنسأل بيه، عشان يستخدم فعلاً.
create index if not exists courier_locations_earth_idx
  on public.courier_locations using gist (public.ll_to_earth(lat, lng));

-- المناديب الموثوقين القريبين من نقطة، الأقرب الأول. بس اللي اتشافوا في آخر
-- ٥ دقايق: موقع قديم معناه إننا مش عارفين هو فين دلوقتي، فمش بنبعتله على أساسه.
create or replace function public.nearest_couriers(
    p_lat double precision,
    p_lng double precision,
    p_radius_m double precision default 8000,
    p_limit integer default 5,
    p_fresh_minutes integer default 5
) returns table (profile_id uuid, distance_m double precision)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    with point as (select public.ll_to_earth(p_lat, p_lng) as p)
    select c.profile_id,
           public.earth_distance((select p from point), public.ll_to_earth(cl.lat, cl.lng)) as distance_m
      from public.couriers c
      join public.courier_locations cl on cl.courier_id = c.profile_id
     where c.review_status = 'approved'
       and not c.is_suspended
       and cl.seen_at > now() - make_interval(mins => greatest(coalesce(p_fresh_minutes, 5), 1))
       -- earth_box الأول (ده اللي بيستخدم الفهرس)، وبعدين المسافة الحقيقية.
       and public.earth_box((select p from point), greatest(coalesce(p_radius_m, 8000), 1))
           @> public.ll_to_earth(cl.lat, cl.lng)
       and public.earth_distance((select p from point), public.ll_to_earth(cl.lat, cl.lng))
           <= greatest(coalesce(p_radius_m, 8000), 1)
     order by distance_m
     limit greatest(coalesce(p_limit, 5), 1);
$function$;

-- داخلي: بيتنادى من الدوال اللي تحت بس. مش محتاج العميل يشوفه.
revoke all on function public.nearest_couriers(double precision, double precision, double precision, integer, integer) from public;
revoke all on function public.nearest_couriers(double precision, double precision, double precision, integer, integer) from anon;
revoke all on function public.nearest_couriers(double precision, double precision, double precision, integer, integer) from authenticated;

-- نقطة الأوردر اللي المندوب بيروحها: المحل لو موجود، وإلا عنوان التوصيل.
create or replace function public._order_point(p_order_id uuid)
returns table (lat double precision, lng double precision)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sh.lat, o.delivery_lat), coalesce(sh.lng, o.delivery_lng)
      from public.orders o
      left join lateral (
            select s.lat, s.lng
              from public.order_shops os
              join public.shops s on s.id = os.shop_id
             where os.order_id = o.id and os.shop_id is not null
             limit 1
           ) sh on true
     where o.id = p_order_id;
$function$;

revoke all on function public._order_point(uuid) from public;
revoke all on function public._order_point(uuid) from anon;
revoke all on function public._order_point(uuid) from authenticated;

-- ── ٢) الإلغاء الآلي بيرجّع فلوس المحل ───────────────────────────────────────
-- نفس الدالة، بس بقت بتمشي على محلات الأوردر وتنادي _refund_shop_payment.
-- الدالة دي بتتأكد بنفسها إن الدفع محفظة وإن الحالة transfer_claimed/confirmed،
-- فمش بتعمل حاجة لأوردر كاش أو أوردر ما اتحولش.
create or replace function public._system_cancel_order(p_order_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_status text;
    v_shop   uuid;
begin
    select status into v_status from public.orders where id = p_order_id for update;
    if not found then return; end if;
    if v_status in ('delivered', 'cancelled', 'failed') then return; end if;

    update public.orders
       set status = 'cancelled',
           closed_at = now(),
           updated_at = now(),
           cancel_reason = coalesce(cancel_reason, nullif(btrim(p_note), ''))
     where id = p_order_id;
    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null;

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, auth.uid(), 'system', 'order_cancelled', v_status, 'cancelled', p_note);

    -- الفلوس: كل محل دفع بالمحفظة بيرجع له حقه، لأن الأوردر خلص قبل التسليم.
    -- ده كان ناقص في مسار الكورن، فالأوردر كان بيتقفل والمحل بيخسر.
    for v_shop in
        select id from public.order_shops where order_id = p_order_id order by created_at
    loop
        perform public._refund_shop_payment(v_shop);
    end loop;
end $function$;

-- ── ٣) مهلة لكل حالة ────────────────────────────────────────────────────────
-- الأوردر اللي بيتعلق في حالة بيفضل مفتوح للأبد، والمحل مستني فلوسه والعميل
-- مستني أوردره. كل حالة بقى ليها سقف، وبعد السقف الأوردر بيتقفل وفلوس المحل
-- بترجع (عن طريق _system_cancel_order اللي فوق).
--
-- الأوردرات اللي كانت متعلقة قبل ما المهلات دي تتشغّل مش بتتلمس: بتتقفل بإيد
-- حد، مش بالكورن. عشان كده أسماؤها مكتوبة هنا.
--
-- النسخة القديمة (بارامترين) لازم تتشال الأول: لو سيبتها، الكورن بينادي
-- `_close_stale_orders(15, 30)` ويلاقي تطابق تام معاها، فالمهلات الجديدة
-- تبقى مكتوبة ومش شغالة.
drop function if exists public._close_stale_orders(integer, integer);

create or replace function public._close_stale_orders(
    p_shop_minutes integer default 15,
    p_courier_minutes integer default 30,
    p_confirmed_minutes integer default 30,
    p_assigned_minutes integer default 60,
    p_picking_minutes integer default 90,
    p_delivering_minutes integer default 150
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop       integer := 0;
    v_courier    integer := 0;
    v_confirmed  integer := 0;
    v_assigned   integer := 0;
    v_picking    integer := 0;
    v_delivering integer := 0;
    v_row        record;
    -- متعلقة من قبل المهلات، وباقية بإيد حد يقرر فيها.
    c_hold constant text[] := array['8U6D','PMET','NM7X','X29Z','EBZA','RKC7','R88L','45UM'];
begin
    -- المحل اللي مردش: الأوردر لسه placed ومحدش لمسه.
    for v_row in
        select o.id, o.code
          from public.orders o
         where o.status = 'placed'
           and o.courier_id is null
           -- ماسكين أوردرين مؤقتًا لحد ما سلسلة التوصيل تخلص (طلب من المين).
           -- الحجز بينتهي لوحده بعد الساعة، مش محتاج حد يفتكر يشيله.
           and not (o.code in ('E48X', '45UM') and now() < timestamptz '2026-12-14 09:15:00+02')
           and o.created_at < now() - make_interval(mins => greatest(coalesce(p_shop_minutes, 15), 1))
         order by o.created_at
         limit 50
    loop
        perform public._system_cancel_order(
            v_row.id,
            'المحل مردش على الأوردر خلال ' || greatest(coalesce(p_shop_minutes, 15), 1) || ' دقيقة، فالأوردر اتقفل لوحده.'
        );
        v_shop := v_shop + 1;
    end loop;

    -- المحل جهّز ومحدش خد الأوردر.
    for v_row in
        select o.id, o.code
          from public.orders o
         where o.status = 'ready'
           and o.courier_id is null
           and not (o.code in ('E48X', '45UM') and now() < timestamptz '2026-12-14 09:15:00+02')
           and o.created_at < now() - make_interval(mins => greatest(coalesce(p_courier_minutes, 30), 1))
         order by o.created_at
         limit 50
    loop
        perform public._system_cancel_order(
            v_row.id,
            'محدش خد الأوردر خلال ' || greatest(coalesce(p_courier_minutes, 30), 1) || ' دقيقة بعد ما بقى جاهز، فاتقفل لوحده.'
        );
        v_courier := v_courier + 1;
    end loop;

    -- المحل قبّل ومحدش خد الأوردر. العدّاد من آخر حركة على الأوردر.
    for v_row in
        select o.id, o.code
          from public.orders o
         where o.status = 'confirmed'
           and o.courier_id is null
           and not (o.code = any (c_hold))
           and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_confirmed_minutes, 30), 1))
         order by o.updated_at
         limit 50
    loop
        perform public._system_cancel_order(
            v_row.id,
            'الأوردر قعد ' || greatest(coalesce(p_confirmed_minutes, 30), 1) || ' دقيقة بعد تأكيد المحل ومحدش خده، فاتقفل لوحده.'
        );
        v_confirmed := v_confirmed + 1;
    end loop;

    -- مندوب ماسك الأوردر بس المحل لسه ما سلمهوش.
    for v_row in
        select o.id, o.code
          from public.orders o
         where o.status = 'assigned'
           and not (o.code = any (c_hold))
           and coalesce(o.assigned_at, o.updated_at) < now() - make_interval(mins => greatest(coalesce(p_assigned_minutes, 60), 1))
         order by coalesce(o.assigned_at, o.updated_at)
         limit 50
    loop
        perform public._system_cancel_order(
            v_row.id,
            'المندوب خد الأوردر ومحركش ' || greatest(coalesce(p_assigned_minutes, 60), 1) || ' دقيقة، فاتقفل لوحده.'
        );
        v_assigned := v_assigned + 1;
    end loop;

    -- مندوب في الطريق للمحل ومش بيرد.
    for v_row in
        select o.id, o.code
          from public.orders o
         where o.status = 'picking_up'
           and not (o.code = any (c_hold))
           and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_picking_minutes, 90), 1))
         order by o.updated_at
         limit 50
    loop
        perform public._system_cancel_order(
            v_row.id,
            'الأوردر قعد ' || greatest(coalesce(p_picking_minutes, 90), 1) || ' دقيقة في مرحلة الاستلام، فاتقفل لوحده.'
        );
        v_picking := v_picking + 1;
    end loop;

    -- مندوب مستلم وطالع للعميل ومش بيوصل.
    for v_row in
        select o.id, o.code
          from public.orders o
         where o.status = 'delivering'
           and not (o.code = any (c_hold))
           and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_delivering_minutes, 150), 1))
         order by o.updated_at
         limit 50
    loop
        perform public._system_cancel_order(
            v_row.id,
            'الأوردر قعد ' || greatest(coalesce(p_delivering_minutes, 150), 1) || ' دقيقة في الطريق ومحدش وصله، فاتقفل لوحده.'
        );
        v_delivering := v_delivering + 1;
    end loop;

    return jsonb_build_object(
        'shop_unanswered', v_shop,
        'no_courier', v_courier,
        'confirmed_stale', v_confirmed,
        'assigned_stale', v_assigned,
        'picking_stale', v_picking,
        'delivering_stale', v_delivering
    );
end $function$;

-- ── ١ (تكملة) التوزيع لأقرب مندوب مش للكل ──────────────────────────────────
create or replace function public._push_couriers_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'net', 'pg_temp'
as $function$
declare
    v_order    public.orders;
    v_ids      uuid[];
    v_messages jsonb;
    v_lat      double precision;
    v_lng      double precision;
begin
    if not public.courier_order_claimable(p_order_id) then return; end if;

    select * into v_order from public.orders where id = p_order_id;

    -- الأقرب الأول: ٥ مناديب في نطاق ٨ كيلو، ومكانهم معروف من آخر ٥ دقايق.
    -- الأول كان بيبعت لكل المتاحين، فمندوب في مدينة تانية كان بياخد إشعار
    -- بأوردر مش هيعرف يوصله.
    select lat, lng into v_lat, v_lng from public._order_point(p_order_id);

    if v_lat is not null and v_lng is not null then
        select array_agg(n.profile_id) into v_ids
          from public.nearest_couriers(v_lat, v_lng, 8000, 5) n
          join public.couriers c on c.profile_id = n.profile_id
         where c.is_available;
    end if;

    -- مفيش حد قريب مكانه معروف؟ منسيبش الأوردر يضيع: ننده على المتاحين كلهم
    -- زي الأول، واللي مش متاح يتنده عليه تحت.
    if v_ids is null then
        select array_agg(profile_id) into v_ids
          from public.couriers
         where review_status = 'approved' and not is_suspended and is_available;
    end if;

    if v_ids is not null and array_length(v_ids, 1) is not null then
        select jsonb_agg(jsonb_build_object(
                   'to', t.token,
                   'title', 'أوردر جديد في المنطقة',
                   'body', format('#%s · %s جنيه ليك', v_order.code, v_order.delivery_fee_cents / 100),
                   'sound', 'default',
                   'priority', 'high',
                   'channelId', 'orders',
                   'data', jsonb_build_object('order_id', v_order.id)))
          into v_messages
          from public.push_tokens t
         where t.profile_id = any(v_ids)
           and t.token like 'Expo%';
        if v_messages is not null then
            perform net.http_post(
                url := 'https://exp.host/--/api/v2/push/send',
                headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
                body := v_messages,
                timeout_milliseconds := 5000
            );
        end if;
    end if;

    -- مفيش حد متاح ياخده؟ ننده على اللي مش متاحين.
    perform public._nudge_couriers_for_order(p_order_id);
end $function$;

-- ── ١ (تكملة) القايمة للقريب بس ─────────────────────────────────────────────
-- المندوب كان بيشوف أوردرات البلد كلها. بقى يشوف اللي في نطاق ١٥ كيلو من
-- مكانه، والأوردرات اللي «محتاجة مساعدة» (عدّت ٤ دقايق من غير مندوب) بتفضل
-- ظاهرة للكل عشان ما يتوهش. لو مكانه مش معروف أو قديم، بيشوف كل حاجة زي الأول.
create or replace function public.courier_basket_feed()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_approved boolean;
    v_lat      double precision;
    v_lng      double precision;
    v_seen     timestamptz;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select (review_status = 'approved' and not is_suspended) into v_approved
      from public.couriers where profile_id = auth.uid();
    if coalesce(v_approved, false) is not true then return '[]'::jsonb; end if;

    perform public.dispatch_sweep(4);

    select cl.lat, cl.lng, cl.seen_at into v_lat, v_lng, v_seen
      from public.courier_locations cl
     where cl.courier_id = auth.uid();
    if v_seen is null or v_seen < now() - interval '5 minutes' then
        v_lat := null;
        v_lng := null;
    end if;

    return coalesce((
        select jsonb_agg(public.courier_basket(o.id) order by o.needs_help desc, o.placed_at)
          from public.orders o
          left join lateral (select pt.lat, pt.lng from public._order_point(o.id) pt) p on true
         where public.courier_order_claimable(o.id)
           and not exists (select 1 from public.order_offers f
                            where f.order_id = o.id
                              and f.courier_id = auth.uid()
                              and f.response = 'rejected')
           and (
                 o.needs_help
                 or v_lat is null
                 or v_lng is null
                 or p.lat is null
                 or p.lng is null
                 or public.earth_distance(public.ll_to_earth(v_lat, v_lng),
                                          public.ll_to_earth(p.lat, p.lng)) <= 15000
               )
    ), '[]'::jsonb);
end $function$;

-- ── ٤) موقع المندوب لحظي للعميل ─────────────────────────────────────────────
-- الجدول مش كان على الريالتايم، فالشاشة كانت بتقرا الموقع مرة واحدة وبس.
do $do$
begin
    if not exists (
        select 1 from pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename = 'courier_locations'
    ) then
        alter publication supabase_realtime add table public.courier_locations;
    end if;
end $do$;
