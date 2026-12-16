-- 0044: المندوب يستلم أوردر "هاتلي" من غير محل يعلّم "جاهز".
-- المحل هنا وصف من العميل، فمفيش حد بيقبل أو بيجهّز: الأوردر بيستقر confirmed
-- والمندوب بياخده، وبيقفل الاستلام من confirmed على طول.
begin;

do $$
declare v text; n text;
begin
    v := pg_get_functiondef('public.order_transition(uuid, text, text, text, uuid)'::regprocedure);
    n := replace(v,
        'if v_order.status not in (''assigned'', ''ready'') then raise exception ''BAD_FROM_%'', v_order.status; end if;',
        'if v_order.status not in (''assigned'', ''ready'', ''confirmed'') then raise exception ''BAD_FROM_%'', v_order.status; end if;');
    if n = v then raise exception 'order_transition: picking_up gate not found'; end if;
    execute n;
end $$;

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
        -- المحل اللي مالوش حساب مالوش صف في cash_ledger (الجدول بيشترط shop_id)،
        -- فبنقفل الدفع على order_shops و payments وبنسجّل الحركة في الأحداث.
        if not v_buy then
            insert into public.cash_ledger (order_id, order_shop_id, shop_id, courier_id, kind, amount_cents)
            values (v_order.id, v_shop.id, v_shop.shop_id, v_order.courier_id,
                    'courier_paid_shop', v_shop.subtotal_cents)
            on conflict do nothing;
        end if;
        update public.payments set status = 'cash_paid_to_shop'
         where order_shop_id = p_order_shop_id and method = 'cash';
    end if;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state, note)
    values (v_order.id, v_shop.id, auth.uid(), public.my_role(), 'shop_picked_up', 'ready', 'picked_up',
            case when v_buy then format('cash paid at shop %s', coalesce(v_shop.adhoc_shop_name, '')) else null end);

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
