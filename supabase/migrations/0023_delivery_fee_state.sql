-- The customer should see that the courier took the delivery fee, once he has.
-- A plain read of what happened, scoped to the people on the order.
create or replace function public.order_delivery_fee_state(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_at    timestamptz;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if not (v_order.customer_id = auth.uid()
            or v_order.courier_id = auth.uid()
            or public.is_ops()
            or exists (select 1 from public.order_shops os
                        where os.order_id = v_order.id and public.is_shop_member(os.shop_id))) then
        raise exception 'NOT_ALLOWED';
    end if;

    select cl.created_at into v_at
      from public.cash_ledger cl
     where cl.order_id = v_order.id and cl.kind = 'courier_collected_delivery'
     limit 1;

    return jsonb_build_object(
        'delivery_fee_cents', v_order.delivery_fee_cents,
        'collected_at', v_at);
end $$;

revoke all on function public.order_delivery_fee_state(uuid) from public;
grant execute on function public.order_delivery_fee_state(uuid) to authenticated;
