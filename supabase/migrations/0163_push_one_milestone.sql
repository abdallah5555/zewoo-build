-- 0163: خبر واحد = بوش واحد
--
-- نص الـbuild lane. فيه حاجتين: الـtrigger بقى بيشتغل لما الحالة تتغيّر فعلاً
-- (كان بيبعت تاني على أي update بيكتب نفس القيمة)، و_notify بقى بيسقط بوش
-- «المندوب بيستلم» لما مفيش وقفة لسه مستنية — يعني أوردر محل واحد بياخد
-- «في الطريق إليك» بس، وسلة فيها وقفة مستنية لسه بتقول «بيستلم» مرة.

drop trigger if exists orders_notify on public.orders;
create trigger orders_notify
    after update of status on public.orders
    for each row
    when (old.status is distinct from new.status)
    execute function public._orders_notify();

CREATE OR REPLACE FUNCTION public._notify(p_kind text, p_order_id uuid, p_status text DEFAULT NULL::text, p_shop_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'net', 'pg_temp'
AS $function$
declare
    v_order    public.orders;
    v_ids      uuid[];
    v_title    text;
    v_body     text;
    v_messages jsonb;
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

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', v_title,
               'body', v_body,
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('order_id', v_order.id)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = any(v_ids)
       and t.token like 'Expo%';

    if v_messages is null then return; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
exception
    when others then
        -- A failed push must never block an order.
        null;
end $function$;
