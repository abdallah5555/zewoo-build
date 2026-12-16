-- 0047: صف cash_ledger لأوردر "هاتلي" كاش.
-- المحل مالوش صف في shops، فالشرط القديم (shop_id not null) كان بيمنع تسجيل
-- إن المندوب دفع للمحل. الشرط بقى يسمح بـshop_id فاضي لصف courier_paid_shop
-- بشرط إن الصف يقول مين اللي اتدفع (note فيه اسم المحل وعنوانه).
-- مفيش أي مبلغ أو قاعدة اتغيرت، ومفيش صف قديم اتلمس.
begin;

alter table public.cash_ledger drop constraint if exists cash_ledger_check;
alter table public.cash_ledger drop constraint if exists cash_ledger_check1;
alter table public.cash_ledger drop constraint if exists cash_ledger_paid_shop_needs_shop;

alter table public.cash_ledger add constraint cash_ledger_paid_shop_needs_shop check (
    kind = 'courier_delivery_earning'
    or (
        order_shop_id is not null
        and (
            shop_id is not null
            or (kind = 'courier_paid_shop' and note is not null and length(btrim(note)) >= 3)
        )
    )
);

create or replace function public.order_shop_pickup(p_order_shop_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_done  integer;
    v_total integer;
    v_buy   boolean;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    if not (public.my_role() = 'ops' or v_order.courier_id = auth.uid()) then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;

    v_buy := (v_order.kind = 'buy_for_me');

    if v_buy then
        if v_shop.status not in ('accepted', 'ready') then
            raise exception 'SHOP_NOT_READY_%', v_shop.status;
        end if;
    else
        if v_shop.status <> 'ready' then raise exception 'SHOP_NOT_READY_%', v_shop.status; end if;
    end if;

    if v_shop.picked_up_at is not null then raise exception 'ALREADY_PICKED_UP'; end if;

    if v_buy then
        if v_order.status not in ('assigned', 'ready', 'confirmed') then
            raise exception 'ORDER_NOT_IN_PICKUP_%', v_order.status;
        end if;
    else
        if v_order.status not in ('assigned', 'picking_up') then
            raise exception 'ORDER_NOT_IN_PICKUP_%', v_order.status;
        end if;
    end if;

    update public.order_shops set picked_up_at = now() where id = p_order_shop_id;

    if v_shop.payment_method = 'cash' then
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

    select count(*) filter (where picked_up_at is not null), count(*)
      into v_done, v_total
      from public.order_shops where order_id = v_order.id and status <> 'dropped';

    if v_order.status in ('assigned', 'confirmed') then
        perform public.order_transition(v_order.id, 'picking_up');
    end if;
    if v_done >= v_total then
        perform public.order_transition(v_order.id, 'delivering');
    end if;
end $$;

revoke all on function public.order_shop_pickup(uuid) from public;
grant execute on function public.order_shop_pickup(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
