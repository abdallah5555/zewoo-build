-- 0070: claim must move a ready order to 'assigned' so the courier can pick up.
-- Without this the courier app claims a basket and then order_shop_pickup refuses
-- with ORDER_NOT_IN_PICKUP_ready, so no shop order can ever be delivered.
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
    if v_order.courier_id is not null then raise exception 'ORDER_ALREADY_TAKEN'; end if;
    if v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_OPEN_%', v_order.status;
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

    perform public._notify('status', p_order_id, 'assigned');

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $function$
;
CREATE OR REPLACE FUNCTION public._order_advance(p_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_status   text;
    v_next     text;
    v_pending  integer;
    v_left     integer;
    v_notready integer;
begin
    select status into v_status from public.orders where id = p_order_id for update;
    if not found then return; end if;

    if v_status = 'placed' then
        select count(*) filter (where status = 'pending'),
               count(*) filter (where status not in ('dropped', 'rejected'))
          into v_pending, v_left
          from public.order_shops where order_id = p_order_id;

        if v_left = 0 then
            perform public._system_cancel_order(p_order_id, 'no shops left in the basket');
        elsif v_pending = 0 then
            update public.orders
               set status = 'confirmed', updated_at = now()
             where id = p_order_id and status = 'placed';
            insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
            values (p_order_id, auth.uid(), 'system', 'order_confirmed', 'placed', 'confirmed',
                    'auto: every remaining shop accepted');
        end if;

    elsif v_status = 'confirmed' then
        select count(*) into v_notready from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected', 'ready');
        if v_notready = 0 then
            -- لو مندوب خد الباسكت وهو لسه مش جاهز، أول ما المحل يخلّص يبقى 'assigned'
            -- مش 'ready'، عشان السحب مايتعلّقش.
            select case when courier_id is not null then 'assigned' else 'ready' end
              into v_next from public.orders where id = p_order_id;
            v_next := coalesce(v_next, 'ready');
            update public.orders
               set status = v_next, ready_at = now(), updated_at = now()
             where id = p_order_id and status = 'confirmed';
            insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
            values (p_order_id, auth.uid(), 'system', 'order_' || v_next, 'confirmed', v_next,
                    'auto: every remaining shop ready');
        end if;
    end if;
end $function$
;
