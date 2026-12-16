-- ============================================================
-- 0030 — فاتورة الأوردر
-- الفاتورة بتتولد لوحدها لحظة تأكيد الأوردر، ومحدش بيكتبها ومحدش
-- بيعدّلها. الأرقام اللي اتأكد عليها العميل بتتخزن مرة واحدة، والشاشات
-- بتقرا منها. لو الأوردر اتغير بعد كده، الفاتورة بتورّي التغيير على إنه
-- تغيير، مش إجمالي جديد بيسكت.
-- ============================================================

create table if not exists public.order_bills (
    order_id    uuid primary key references public.orders(id) on delete cascade,
    snapshot    jsonb not null,
    created_at  timestamptz not null default now()
);

alter table public.order_bills enable row level security;

drop policy if exists order_bills_read on public.order_bills;
create policy order_bills_read on public.order_bills for select to authenticated
    using (public.can_see_order(order_id) or public.is_ops());
-- مفيش سياسة كتابة: الفاتورة بتتكتب من الـ trigger بس ومحدش بيعدّلها.

-- الأرقام اللي الفاتورة بتعرضها، من الأوردر نفسه: الأصناف والكميات وسعر
-- كل صنف، حساب كل محل، رسوم التوصيل، إجمالي الأوردر، والعنوان.
-- المحل اللي اتشال أو اترفض مش داخل في الحساب.
create or replace function public._order_bill_state(p_order_id uuid)
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
    select jsonb_build_object(
        'items_total_cents', o.basket_total_cents,
        'delivery_fee_cents', o.delivery_fee_cents,
        'order_total_cents', o.total_cents,
        'lines', coalesce(l.lines, '[]'::jsonb),
        'shops', coalesce(s.shops, '[]'::jsonb),
        'cash_to_shops_cents', coalesce(c.cash_to_shops, 0),
        'cash_from_customer_cents', o.delivery_fee_cents + coalesce(c.cash_to_shops, 0)
    )
    from public.orders o
    left join lateral (
        select jsonb_agg(jsonb_build_object(
                   'order_item_id', oi.id,
                   'shop_id', os.shop_id,
                   'shop_name', s.name,
                   'name', oi.name,
                   'unit_price_cents', oi.unit_price_cents,
                   'quantity', oi.quantity,
                   'line_total_cents', oi.line_total_cents)
                 order by os.position, oi.created_at, oi.id) as lines
          from public.order_items oi
          join public.order_shops os on os.id = oi.order_shop_id
          join public.shops s on s.id = os.shop_id
         where os.order_id = o.id
           and os.status not in ('dropped', 'rejected')
    ) l on true
    left join lateral (
        select jsonb_agg(jsonb_build_object(
                   'shop_id', os.shop_id,
                   'shop_name', s.name,
                   'position', os.position,
                   'payment_method', os.payment_method,
                   'wallet_number', os.wallet_number_snapshot,
                   'subtotal_cents', os.subtotal_cents)
                 order by os.position) as shops
          from public.order_shops os
          join public.shops s on s.id = os.shop_id
         where os.order_id = o.id
           and os.status not in ('dropped', 'rejected')
    ) s on true
    left join lateral (
        select sum(os.subtotal_cents) as cash_to_shops
          from public.order_shops os
         where os.order_id = o.id
           and os.status not in ('dropped', 'rejected')
           and os.payment_method = 'cash'
    ) c on true
    where o.id = p_order_id
$$;

revoke all on function public._order_bill_state(uuid) from public;

-- بتتولد عند إنشاء الأوردر. الأصناف بتتكتب بعد صف الأوردر في نفس العملية،
-- فالـ trigger بيستنى لآخر العملية عشان يلاقيهم كلهم.
create or replace function public._order_bill_capture()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    insert into public.order_bills (order_id, snapshot)
    values (new.id, public._order_bill_state(new.id))
    on conflict (order_id) do nothing;
    return new;
end $$;

revoke all on function public._order_bill_capture() from public;

drop trigger if exists order_bill_capture on public.orders;
create constraint trigger order_bill_capture
    after insert on public.orders
    deferrable initially deferred
    for each row execute function public._order_bill_capture();

-- الشاشات بتقرا من هنا: الأرقام اللي اتأكدت، والأرقام دلوقتي.
create or replace function public.order_bill(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_base  jsonb;
begin
    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if not (public.is_ops() or public.can_see_order(p_order_id)) then
        raise exception 'NOT_ALLOWED';
    end if;

    -- المندوب بيشوفها لما يستلم الأوردر بس، مش وهو بيتفرج على العروض.
    if public.my_role() = 'courier' and v_order.courier_id is distinct from auth.uid() then
        raise exception 'COURIER_NOT_ASSIGNED';
    end if;

    select snapshot into v_base from public.order_bills where order_id = p_order_id;

    return jsonb_build_object(
        'order_id', v_order.id,
        'code', v_order.code,
        'address', v_order.delivery_address_text,
        'payment_mode', v_order.payment_mode,
        'status', v_order.status,
        'confirmed_at', v_order.placed_at,
        'baseline', v_base,
        'current', public._order_bill_state(p_order_id));
end $$;

grant execute on function public.order_bill(uuid) to authenticated;

-- الأوردرات اللي موجودة قبل الترحيل: فاتورتها هي حالتها الحالية.
insert into public.order_bills (order_id, snapshot)
select o.id, public._order_bill_state(o.id) from public.orders o
on conflict (order_id) do nothing;

notify pgrst, 'reload schema';
