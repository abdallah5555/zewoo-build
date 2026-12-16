-- 0114: a courier cannot take a shop order the shop has not finished.
--
-- The build agent found a courier holding two orders whose shop stop was still
-- waiting. He was right, and it is a hole: courier_claim_basket accepted
-- placed/confirmed/ready, while accept_offer (the other way a courier takes an
-- order) already refuses anything that is not ready. So ready was the intended
-- rule and the claim path was the outlier. A courier could lock capacity and
-- cash on an order the shop might still reject, and the shop's own decision
-- stopped mattering.
--
-- Fixed: an order that has a real shop stop can only be claimed once it is
-- ready. An order with no shop account - buy-for-me, and the parcel errand -
-- keeps working from the moment it is placed, because there is no shop to wait
-- for. The feed now shows exactly what can be claimed, so a courier never sees
-- an order and then gets an error when he taps it.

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
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    -- الأوردر اللي إنت طالبه بنفسك مش بتاخده: تسليم وهمي بيفتح فلوس وسعة
    if v_order.customer_id = auth.uid() then
        raise exception 'CANNOT_TAKE_YOUR_OWN_ORDER';
    end if;
    if v_order.courier_id is not null then raise exception 'ORDER_ALREADY_TAKEN'; end if;
    -- اللي رفض الباسكت ميقدرش ياخده بعد كده من غير ما يغيّر رأيه من القايمة.
    if exists (select 1 from public.order_offers f
                where f.order_id = p_order_id
                  and f.courier_id = auth.uid()
                  and f.response = 'rejected') then
        raise exception 'ALREADY_REJECTED_BY_YOU';
    end if;
    if v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_OPEN_%', v_order.status;
    end if;

    -- أوردر محل حقيقي ما يتاخدش غير لما المحل يخلصه ويبقى جاهز. قبل كده المحل
    -- ممكن يرفض، والمندوب يكون قافل سعة وفلوس على أوردر مش موجود. الأوردر اللي
    -- مفيهوش محل بحساب (buy-for-me والبريدج) مالوش محل يقبل، فبيتاخد زي ما هو.
    -- الشرط على حالة المحل نفسه مش على حالة الأوردر، عشان ما نعتمدش على
    -- _order_advance تكون لحقت تحدّث الأوردر.
    if exists (select 1 from public.order_shops os
                where os.order_id = p_order_id
                  and os.shop_id is not null
                  and os.status not in ('ready', 'picked_up')) then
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

    -- الباسكت اللي المحل خلّصه بيتحول 'assigned' وقت ما المندوب ياخده،
    -- عشان السحب من المحل (order_shop_pickup) يبقى مسموح من غير خطوة زيادة.
    if exists (select 1 from public.order_shops os
                where os.order_id = p_order_id and os.shop_id is not null) then
        update public.orders set status = 'assigned', updated_at = now()
         where id = p_order_id and status in ('placed', 'confirmed', 'ready');
        insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state)
        values (p_order_id, auth.uid(), 'courier', 'order_assigned', v_order.status, 'assigned');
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

    perform public._notify('status', p_order_id, 'assigned');

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $function$;

CREATE OR REPLACE FUNCTION public.courier_basket_feed()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_approved boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select (review_status = 'approved' and not is_suspended) into v_approved
      from public.couriers where profile_id = auth.uid();
    if coalesce(v_approved, false) is not true then return '[]'::jsonb; end if;

    perform public.dispatch_sweep(4);

    return coalesce((
        select jsonb_agg(public.courier_basket(o.id) order by o.needs_help desc, o.placed_at)
          from public.orders o
         where o.courier_id is null
           -- القايمة بتوري اللي المندوب يقدر ياخده فعلاً: أوردر المحل لما يبقى
           -- جاهز، وأوردر buy-for-me من أول لحظة لأنه مفيهوش محل يقبل.
           and o.status in ('placed', 'confirmed', 'ready')
           and not exists (select 1 from public.order_shops os
                            where os.order_id = o.id
                              and os.shop_id is not null
                              and os.status not in ('ready', 'picked_up'))
           and not exists (select 1 from public.order_offers f
                            where f.order_id = o.id
                              and f.courier_id = auth.uid()
                              and f.response = 'rejected')
    ), '[]'::jsonb);
end $function$;
