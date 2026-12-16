-- 0046: تأكيد التحويل في أوردر "هاتلي".
begin;
create or replace function public.payment_confirm_transfer(p_order_shop_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_ok    boolean;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    v_ok := (public.my_role() = 'ops')
            or public.is_shop_member(v_shop.shop_id)
            or (v_order.kind = 'buy_for_me' and v_order.courier_id = auth.uid());
    if not v_ok then raise exception 'NOT_ALLOWED'; end if;

    if v_order.status in ('cancelled', 'failed', 'delivered') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;
    if v_shop.payment_method <> 'wallet' then raise exception 'NOT_A_TRANSFER_SHOP'; end if;
    if v_shop.payment_status = 'transfer_confirmed' then raise exception 'ALREADY_CONFIRMED'; end if;
    if v_shop.payment_status not in ('transfer_claimed','unpaid') then
        raise exception 'BAD_FROM_%', v_shop.payment_status;
    end if;

    update public.order_shops set payment_status = 'transfer_confirmed'
     where id = p_order_shop_id;

    insert into public.payments (order_id, order_shop_id, method, status, amount_cents,
                                 confirmed_at, confirmed_by)
    values (v_order.id, p_order_shop_id, 'wallet', 'transfer_confirmed', v_shop.subtotal_cents,
            now(), auth.uid())
    on conflict (order_shop_id) do update
        set status = 'transfer_confirmed', confirmed_at = now(), confirmed_by = auth.uid();

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state)
    values (v_order.id, p_order_shop_id, auth.uid(), public.my_role(), 'transfer_confirmed',
            v_shop.payment_status, 'transfer_confirmed');
end $$;
grant execute on function public.payment_confirm_transfer(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
