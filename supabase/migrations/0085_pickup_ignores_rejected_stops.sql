-- order_shop_pickup counts the stops it is waiting for with "status <> 'dropped'",
-- so a shop that rejected its stop still counted as a stop that has to be picked
-- up. The basket then stayed 'picking_up' forever after the last real pickup and
-- order_transition to 'delivered' refused with BAD_FROM_picking_up.
-- Count only the stops that are still real work, the same way _order_advance and
-- _recompute_order_fee already do. Nothing else in the function changes.

create or replace function public.order_shop_pickup(p_order_shop_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_done  integer;
    v_total integer;
    v_adhoc boolean;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    if not (public.my_role() = 'ops' or v_order.courier_id = auth.uid()) then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;

    v_adhoc := (v_order.kind in ('buy_for_me', 'parcel'));

    if v_adhoc then
        if v_shop.status not in ('accepted', 'ready') then
            raise exception 'SHOP_NOT_READY_%', v_shop.status;
        end if;
    else
        if v_shop.status <> 'ready' then raise exception 'SHOP_NOT_READY_%', v_shop.status; end if;
    end if;

    if v_shop.picked_up_at is not null then raise exception 'ALREADY_PICKED_UP'; end if;

    if v_order.kind = 'parcel' then
        if v_order.parcel_photo_path is null then raise exception 'PHOTO_REQUIRED'; end if;
        if v_order.parcel_confirmed_at is null then raise exception 'MATCH_NOT_CONFIRMED'; end if;
    end if;

    if v_adhoc then
        if v_order.status not in ('assigned', 'ready', 'confirmed') then
            raise exception 'ORDER_NOT_IN_PICKUP_%', v_order.status;
        end if;
    else
        if v_order.status not in ('assigned', 'picking_up') then
            raise exception 'ORDER_NOT_IN_PICKUP_%', v_order.status;
        end if;
    end if;

    update public.order_shops set picked_up_at = now() where id = p_order_shop_id;

    if v_shop.payment_method = 'cash' and v_order.kind <> 'parcel' then
        update public.order_shops set payment_status = 'cash_paid_to_shop'
         where id = p_order_shop_id;

        insert into public.cash_ledger (order_id, order_shop_id, shop_id, courier_id, kind, amount_cents, note)
        values (v_order.id, v_shop.id, v_shop.shop_id, v_order.courier_id,
                'courier_paid_shop', v_shop.subtotal_cents,
                case when v_shop.shop_id is null
                     then format('buy for me: %s، %s',
                                 coalesce(v_shop.adhoc_shop_name, 'محل من غير حساب'),
                                 coalesce(v_shop.adhoc_shop_address, ''))
                     else null end)
        on conflict do nothing;

        update public.payments set status = 'cash_paid_to_shop'
         where order_shop_id = p_order_shop_id and method = 'cash';
    end if;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state)
    values (v_order.id, v_shop.id, auth.uid(), public.my_role(), 'shop_picked_up', 'ready', 'picked_up');

    -- a rejected stop is not work any more
    select count(*) filter (where picked_up_at is not null), count(*)
      into v_done, v_total
      from public.order_shops where order_id = v_order.id and status not in ('dropped', 'rejected');

    if v_order.status in ('assigned', 'confirmed') then
        perform public.order_transition(v_order.id, 'picking_up');
    end if;
    if v_done >= v_total then
        perform public.order_transition(v_order.id, 'delivering');
    end if;
end $function$;
