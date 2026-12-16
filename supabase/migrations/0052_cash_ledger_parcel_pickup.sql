-- ============================================================
-- ٠٠٥٢ — تحصيل كاش الطرد
-- ============================================================
-- الطرد مالوش محل، فسطر الاستلام بتاعه shop_id = null ومبلغه صفر.
-- من غير التعديل ده المندوب مش يقدر يقفل السطر، والأوردر ما يوصلش
-- لـ delivered (PAYMENT_NOT_CLOSED). المبلغ والقواعد والصفوف القديمة
-- ما اتغيرتش: بس kinds مسموح لها shop_id فاضي لما الملاحظة تسمّي اللي اتدفع له.

begin;

alter table public.cash_ledger drop constraint if exists cash_ledger_paid_shop_needs_shop;
alter table public.cash_ledger add constraint cash_ledger_paid_shop_needs_shop check (
    kind in ('courier_delivery_earning', 'courier_collected_delivery')
    or (
        order_shop_id is not null
        and (
            shop_id is not null
            or (kind in ('courier_paid_shop', 'courier_collected_customer') and note is not null and length(btrim(note)) >= 3)
        )
    )
);

alter table public.cash_ledger drop constraint if exists cash_ledger_party_check;
alter table public.cash_ledger add constraint cash_ledger_party_check check (
    kind in ('courier_delivery_earning', 'courier_collected_delivery')
    or (
        order_shop_id is not null
        and (
            shop_id is not null
            or (kind in ('courier_paid_shop', 'courier_collected_customer') and note is not null and length(btrim(note)) >= 3)
        )
    )
);

create or replace function public.payment_collect_cash(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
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
    loop
        update public.order_shops set payment_status = 'cash_collected'
         where id = v_shop.id;
        insert into public.cash_ledger (order_id, order_shop_id, shop_id, courier_id, kind, amount_cents, note)
        values (p_order_id, v_shop.id, v_shop.shop_id, v_order.courier_id,
                'courier_collected_customer', v_shop.subtotal_cents,
                case when v_shop.shop_id is null
                     then format('parcel pickup: %s، %s',
                                 coalesce(v_shop.adhoc_shop_name, ''),
                                 coalesce(v_shop.adhoc_shop_address, ''))
                     else null end)
        on conflict do nothing;
        insert into public.payments (order_id, order_shop_id, method, status, amount_cents)
        values (p_order_id, v_shop.id, 'cash', 'cash_collected', v_shop.subtotal_cents)
        on conflict (order_shop_id) do update set status = 'cash_collected';
    end loop;
end $$;

revoke all on function public.payment_collect_cash(uuid) from public;
grant execute on function public.payment_collect_cash(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
