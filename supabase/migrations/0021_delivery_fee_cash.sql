-- Delivery fee is cash to the courier at handover. The wallet transfer stays the
-- shop's amount only, so the courier is the one who takes the fee, and taking it
-- settles his delivery earning in the same moment.

-- ١. نوسّع جدول الكاش بنوع جديد: المندوب قبض التوصيل من العميل
do $$
declare c record;
begin
    for c in select conname from pg_constraint
              where conrelid = 'public.cash_ledger'::regclass and contype = 'c'
    loop
        execute format('alter table public.cash_ledger drop constraint %I', c.conname);
    end loop;
end $$;

alter table public.cash_ledger
    add constraint cash_ledger_kind_check check (
        kind in ('courier_paid_shop','courier_collected_customer',
                 'courier_delivery_earning','courier_collected_delivery')),
    add constraint cash_ledger_amount_check check (amount_cents >= 0),
    add constraint cash_ledger_status_check check (status in ('open','settled')),
    add constraint cash_ledger_party_check check (
        kind in ('courier_delivery_earning','courier_collected_delivery')
        or (order_shop_id is not null and shop_id is not null));

create unique index if not exists cash_ledger_delivery_collected_uidx
    on public.cash_ledger (order_id) where kind = 'courier_collected_delivery';

-- ٢. المندوب بيقبض التوصيل كاش من العميل وقت التسليم
create or replace function public.courier_collect_delivery_fee(p_order_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.courier_id is distinct from auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.status not in ('picking_up','delivering') then
        raise exception 'ORDER_NOT_IN_DELIVERY_%', v_order.status;
    end if;

    if exists (select 1 from public.cash_ledger
                where order_id = p_order_id and kind = 'courier_collected_delivery') then
        raise exception 'DELIVERY_FEE_ALREADY_COLLECTED';
    end if;

    if v_order.delivery_fee_cents > 0 then
        -- The fee is his own money, so the row is born settled: it records how the
        -- earning was paid instead of adding cash he owes the platform.
        insert into public.cash_ledger (order_id, courier_id, kind, amount_cents,
                                        status, settled_at, settled_by, note)
        values (p_order_id, auth.uid(), 'courier_collected_delivery',
                v_order.delivery_fee_cents, 'settled', now(), auth.uid(),
                'delivery fee collected in cash from the customer');
    end if;

    update public.cash_ledger
       set status = 'settled',
           settled_at = coalesce(settled_at, now()),
           settled_by = coalesce(settled_by, auth.uid())
     where order_id = p_order_id
       and kind = 'courier_delivery_earning'
       and status = 'open';

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'courier', 'delivery_fee_collected', 'cash from customer');

    return jsonb_build_object('delivery_fee_cents', v_order.delivery_fee_cents);
end $$;

revoke all on function public.courier_collect_delivery_fee(uuid) from public;
grant execute on function public.courier_collect_delivery_fee(uuid) to authenticated;

-- ٣. السلة بقت بتقول للمندوب قبض التوصيل ولا لسه
create or replace function public.courier_basket(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_mine  boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if not found then return null; end if;

    v_mine := coalesce(v_order.courier_id = auth.uid(), false);
    if not v_mine and v_order.status <> 'ready' then
        raise exception 'ORDER_NOT_AVAILABLE';
    end if;

    return jsonb_build_object(
        'order_id', v_order.id,
        'code', v_order.code,
        'status', v_order.status,
        'mine', v_mine,
        'shops_count', v_order.shops_count,
        'straight_km', v_order.straight_km,
        'chargeable_km', v_order.chargeable_km,
        'delivery_fee_cents', v_order.delivery_fee_cents,
        'delivery_fee_collected', exists (
            select 1 from public.cash_ledger cl
             where cl.order_id = v_order.id and cl.kind = 'courier_collected_delivery'),
        'basket_total_cents', v_order.basket_total_cents,
        'total_cents', v_order.total_cents,
        'payment_mode', v_order.payment_mode,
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
                       'name', s.name,
                       'address', s.address_text,
                       'phone', s.phone,
                       'lat', s.lat,
                       'lng', s.lng,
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
              join public.shops s on s.id = os.shop_id
             where os.order_id = v_order.id
               and os.status not in ('dropped', 'rejected')), '[]'::jsonb));
end $$;
