-- The courier's delivery earning has to exist on a wallet order too: until now the
-- only place that booked it was the cash-collection step, which a wallet-only order
-- never runs. Collecting the fee books it, settled, because the customer paid it in cash.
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

    -- The fee is his earning, and the customer just paid it to him in cash, so the
    -- earning is booked settled. On a wallet order nothing else books this row, so
    -- it is created here when it does not exist yet.
    insert into public.cash_ledger (order_id, courier_id, kind, amount_cents,
                                    status, settled_at, settled_by, note)
    values (p_order_id, auth.uid(), 'courier_delivery_earning',
            v_order.delivery_fee_cents, 'settled', now(), auth.uid(),
            'paid in cash by the customer at handover')
    on conflict (order_id) where kind = 'courier_delivery_earning' do update
       set status = 'settled',
           settled_at = coalesce(public.cash_ledger.settled_at, now()),
           settled_by = coalesce(public.cash_ledger.settled_by, auth.uid());

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'courier', 'delivery_fee_collected', 'cash from customer');

    return jsonb_build_object('delivery_fee_cents', v_order.delivery_fee_cents);
end $$;
