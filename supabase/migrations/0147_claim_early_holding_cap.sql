-- 0147: المندوب يمسك بدري، بس ما يمسكش كل حاجة
--
-- ١) البوابة: courier_order_claimable بقت تسأل وقفات الأوردر نفسها — يكفي محل
--    واحد قبل (accepted/preparing/ready) بدل ما تستنى كل المحلات توافق
--    (الأوردر ما بيبقاش 'confirmed' غير لما الكل يوافق).
-- ٢) سقف الماسك: أوردرين ماسكهم ولسه ما استلم منهم حاجة. الفحص عند الكليم بس،
--    والاستلام ما بيرفضش أبداً — السقف هو اللي بيقيّد.
-- ٣) courier_basket بقى بيرجّع dropped_stops كمان، عشان الكارت يقدر يسمّي
--    المحل اللي شال نفسه من السلة بدل ما الوقفة تختفي من غير أثر.
-- سقف الوقفات الكلي وفلوس الكاش زي ما هما.

CREATE OR REPLACE FUNCTION public.courier_order_claimable(p_order_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
    select exists (
        select 1
          from public.orders o
         where o.id = p_order_id
           and o.courier_id is null
           and case
                 when exists (select 1 from public.order_shops os
                               where os.order_id = o.id and os.shop_id is not null)
                 then exists (select 1 from public.order_shops os
                               where os.order_id = o.id
                                 and os.status in ('accepted', 'preparing', 'ready'))
                 else o.status in ('placed', 'confirmed', 'ready')
               end
    );
$function$;

CREATE OR REPLACE FUNCTION public.courier_claim_basket(p_order_id uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order   public.orders;
    v_zone    public.zones;
    v_cap     integer;
    v_stops   integer;
    v_baskets integer;
    v_cash    integer;
    v_holding integer;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if v_order.customer_id = auth.uid() then
        raise exception 'CANNOT_TAKE_YOUR_OWN_ORDER';
    end if;
    if v_order.courier_id is not null then raise exception 'ORDER_ALREADY_TAKEN'; end if;
    if exists (select 1 from public.order_offers f
                where f.order_id = p_order_id
                  and f.courier_id = auth.uid()
                  and f.response = 'rejected') then
        raise exception 'ALREADY_REJECTED_BY_YOU';
    end if;
    if v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_OPEN_%', v_order.status;
    end if;

    -- أوردر محل حقيقي ما يتاخدش غير لما المحل يخلصه. الشرط نفسه اللي في
    -- القايمة والبوش، عشان اللي المندوب شايفه هو اللي ياخده.
    if not public.courier_order_claimable(p_order_id) then
        raise exception 'ORDER_NOT_READY_YET';
    end if;

    if not exists (select 1 from public.couriers
                    where profile_id = auth.uid() and review_status = 'approved' and not is_suspended) then
        raise exception 'COURIER_NOT_APPROVED';
    end if;

    v_cap   := public.courier_capacity_stops(auth.uid());
    v_stops := public.courier_active_stops(auth.uid());
    if v_stops + v_order.shops_count > v_cap then
        raise exception 'CAPACITY_EXCEEDED capacity=% active=%', v_cap, v_stops;
    end if;

    select count(*) into v_baskets from public.orders
     where courier_id = auth.uid()
       and status not in ('delivered', 'cancelled', 'failed')
       and shops_count > 1;
    if v_order.shops_count > 1 and v_baskets >= 2 then
        raise exception 'BASKET_LIMIT_REACHED';
    end if;

    -- سقف الماسك: أوردرين ماسكهم ولسه ما استلمش منهم حاجة. ده اللي بيمنع إن حد
    -- يمسك عشر سلات وهو واقف، والاستلام نفسه ما بيرفضش أبداً.
    select count(*) into v_holding
      from public.orders o
     where o.courier_id = auth.uid()
       and o.status not in ('delivered', 'cancelled', 'failed')
       and not exists (select 1 from public.order_shops os
                        where os.order_id = o.id and os.picked_up_at is not null);
    if v_holding >= 2 then
        raise exception 'HOLDING_LIMIT_REACHED holding=%', v_holding;
    end if;

    if v_order.payment_mode = 'cash' then
        select * into v_zone from public.zones where id = v_order.zone_id;
        v_cash := public.courier_open_cash_cents(auth.uid());
        if v_cash + v_order.basket_total_cents > v_zone.courier_cash_limit_cents then
            raise exception 'CASH_LIMIT_REACHED open=% basket=%', v_cash, v_order.basket_total_cents;
        end if;
    end if;

    update public.orders
       set courier_id = auth.uid(), assigned_at = now(), updated_at = now()
     where id = p_order_id;

    -- لو الأوردر جاهز خلاص، خده يبقى 'assigned' على طول. لو المحل لسه بيجهّز،
    -- الأوردر بيفضل زي ما هو (placed/confirmed) والمندوب ماسكه بـ courier_id،
    -- ولما المحل يخلص _order_advance بتنقله 'assigned' لوحده. عشان ما نقولش
    -- للعميل إن المندوب جاي قبل ما المحل يقبل أصلاً.
    if v_order.status = 'ready' then
        update public.orders set status = 'assigned', updated_at = now()
         where id = p_order_id and status = 'ready';
        insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state)
        values (p_order_id, auth.uid(), 'courier', 'order_assigned', 'ready', 'assigned');
    end if;
    update public.couriers
       set first_order_at = coalesce(first_order_at, now())
     where profile_id = auth.uid();

    insert into public.order_offers (order_id, courier_id, stops_count, cash_basket_cents,
                                     offered_at, expires_at, response, responded_at)
    values (p_order_id, auth.uid(), v_order.shops_count,
            case when v_order.payment_mode = 'cash' then v_order.basket_total_cents else 0 end,
            now(), now() + interval '120 seconds', 'accepted', now())
    on conflict (order_id, courier_id) do update
        set response = 'accepted', responded_at = now(), offered_at = now();

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state)
    values (p_order_id, auth.uid(), 'courier', 'courier_took_order', v_order.status, v_order.status);

    select * into v_order from public.orders where id = p_order_id;

    -- أوردر المحل: تحديث الحالة لـ assigned بيشغّل orders_notify، والإشعار بيطلع
    -- من هناك. لو بعتنا هنا كمان، المندوب بياخد إشعارين على نفس الأوردر.
    -- أوردر buy-for-me حالته ما بتتغيرش وقت الكليم، فالإشعار بيطلع من هنا.
    if v_order.status <> 'assigned' then
        perform public._notify('status', p_order_id, 'assigned');
    end if;
    return v_order;
end $function$;

CREATE OR REPLACE FUNCTION public.courier_basket_old(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order public.orders;
    v_mine  boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    v_mine := coalesce(v_order.courier_id = auth.uid(), false);
    if not v_mine and v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_AVAILABLE';
    end if;

    return jsonb_build_object(
        'order_id', v_order.id,
        'code', v_order.code,
        'status', v_order.status,
        'kind', v_order.kind,
        'mine', v_mine,
        'shops_count', v_order.shops_count,
        'straight_km', v_order.straight_km,
        'chargeable_km', v_order.chargeable_km,
        'delivery_fee_cents', v_order.delivery_fee_cents,
        'addon_cents', coalesce((v_order.fee_rule ->> 'addon_cents')::integer, 0),
        'basket_total_cents', v_order.basket_total_cents,
        'total_cents', v_order.total_cents,
        'payment_mode', v_order.payment_mode,
        'parcel_description', v_order.parcel_description,
        'parcel_photo_path', v_order.parcel_photo_path,
        'parcel_confirmed_at', v_order.parcel_confirmed_at,
        'cash_basket_cents', case when v_order.payment_mode = 'cash'
                                  then v_order.basket_total_cents else 0 end,
        'ready_at', v_order.ready_at,
        'assigned_at', v_order.assigned_at,
        'dropoff', jsonb_build_object(
            'address', v_order.delivery_address_text,
            'lat', v_order.delivery_lat,
            'lng', v_order.delivery_lng,
            'notes', v_order.delivery_notes),
        'shops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_shop_id', os.id,
                       'shop_id', s.id,
                       'position', os.position,
                       'name', coalesce(s.name, os.adhoc_shop_name),
                       'address', coalesce(s.address_text, os.adhoc_shop_address),
                       'phone', coalesce(s.phone, os.adhoc_shop_phone),
                       'lat', coalesce(s.lat, os.adhoc_shop_lat),
                       'lng', coalesce(s.lng, os.adhoc_shop_lng),
                       'status', os.status,
                       'subtotal_cents', os.subtotal_cents,
                       'payment_method', os.payment_method,
                       'payment_status', os.payment_status,
                       'wallet_number', os.wallet_number_snapshot,
                       'picked_up_at', os.picked_up_at,
                       'items', coalesce((
                           select jsonb_agg(jsonb_build_object(
                                      'name', oi.name,
                                      'quantity', oi.quantity,
                                      'line_total_cents', oi.line_total_cents,
                                      'note', oi.note) order by oi.created_at)
                             from public.order_items oi
                            where oi.order_shop_id = os.id), '[]'::jsonb))
                   order by os.position)
              from public.order_shops os
              left join public.shops s on s.id = os.shop_id
             where os.order_id = v_order.id
               and os.status not in ('dropped', 'rejected')), '[]'::jsonb),
        -- الوقفات اللي خرجت من السلة بعد ما المندوب مسكها: بترجع بالاسم والسبب
        -- عشان الكارت يقدر يقول «مطعم كذا شال نفسه» بدل ما تختفي في صمت.
        'dropped_stops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_shop_id', os.id,
                       'shop_id', s.id,
                       'name', coalesce(s.name, os.adhoc_shop_name),
                       'status', os.status,
                       'reason', os.reject_reason,
                       'at', coalesce(os.closed_at, os.created_at)) order by os.position)
              from public.order_shops os
              left join public.shops s on s.id = os.shop_id
             where os.order_id = v_order.id
               and os.status in ('dropped', 'rejected')), '[]'::jsonb));
end $function$;
