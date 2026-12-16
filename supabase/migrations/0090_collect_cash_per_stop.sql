-- Collecting cash from the customer is per stop.
--
-- Before this, taking the money once marked every cash stop in the basket
-- collected, including a shop the courier had not picked up yet. Picking that
-- shop up afterwards set it back to cash_paid_to_shop, and the order could not
-- be delivered until he collected again. Now a stop can only be collected after
-- it was actually picked up, and the courier can collect stop by stop.

create or replace function public._collect_cash_stop(p_order_shop_id uuid, p_courier_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop public.order_shops;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    if v_shop.payment_method <> 'cash' then return; end if;
    if v_shop.status in ('dropped', 'rejected') then return; end if;
    if v_shop.picked_up_at is null then raise exception 'STOP_NOT_PICKED_UP'; end if;

    update public.order_shops set payment_status = 'cash_collected'
     where id = p_order_shop_id;

    insert into public.cash_ledger (order_id, order_shop_id, shop_id, courier_id, kind, amount_cents, note)
    values (v_shop.order_id, v_shop.id, v_shop.shop_id, p_courier_id,
            'courier_collected_customer', v_shop.subtotal_cents,
            case when v_shop.shop_id is null
                 then format('parcel pickup: %s، %s',
                             coalesce(v_shop.adhoc_shop_name, ''),
                             coalesce(v_shop.adhoc_shop_address, ''))
                 else null end)
    on conflict do nothing;

    insert into public.payments (order_id, order_shop_id, method, status, amount_cents)
    values (v_shop.order_id, v_shop.id, 'cash', 'cash_collected', v_shop.subtotal_cents)
    on conflict (order_shop_id) do update set status = 'cash_collected';
end $function$;

revoke all on function public._collect_cash_stop(uuid, uuid) from public, anon, authenticated;

-- One stop, the one whose money he is holding right now.
create or replace function public.payment_collect_cash_stop(p_order_shop_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop  public.order_shops;
    v_order public.orders;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if not (public.my_role() = 'ops' or v_order.courier_id = auth.uid()) then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;
    if v_order.status not in ('picking_up', 'delivering') then
        raise exception 'ORDER_NOT_IN_DELIVERY_%', v_order.status;
    end if;

    perform public._collect_cash_stop(p_order_shop_id, v_order.courier_id);
end $function$;

grant execute on function public.payment_collect_cash_stop(uuid) to authenticated;

-- The whole basket still works, but it now only touches the stops he picked up.
create or replace function public.payment_collect_cash(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_order public.orders;
    v_shop  record;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if not (public.my_role() = 'ops' or v_order.courier_id = auth.uid()) then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;
    if v_order.status not in ('picking_up', 'delivering') then
        raise exception 'ORDER_NOT_IN_DELIVERY_%', v_order.status;
    end if;

    for v_shop in
        select * from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected')
           and payment_method = 'cash'
           and picked_up_at is not null
    loop
        perform public._collect_cash_stop(v_shop.id, v_order.courier_id);
    end loop;
end $function$;

grant execute on function public.payment_collect_cash(uuid) to authenticated;
