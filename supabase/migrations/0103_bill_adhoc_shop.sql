-- فاتورة "اشتريلي" كانت فاضية: المحل اللي مالوش حساب في التطبيق shop_id بتاعه NULL،
-- والفاتورة كانت بتعمل inner join على shops، فالسطر وكل أصنافه بيقعوا من الفاتورة.
-- كل قارئ تاني لـ order_shops بيستخدم left join واسم المحل الحر، والفاتورة هي اللي فاتت.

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
                   'shop_name', coalesce(s.name, os.adhoc_shop_name),
                   'name', oi.name,
                   'unit_price_cents', oi.unit_price_cents,
                   'quantity', oi.quantity,
                   'line_total_cents', oi.line_total_cents)
                 order by os.position, oi.created_at, oi.id) as lines
          from public.order_items oi
          join public.order_shops os on os.id = oi.order_shop_id
          left join public.shops s on s.id = os.shop_id
         where os.order_id = o.id
           and os.status not in ('dropped', 'rejected')
    ) l on true
    left join lateral (
        select jsonb_agg(jsonb_build_object(
                   'shop_id', os.shop_id,
                   'shop_name', coalesce(s.name, os.adhoc_shop_name),
                   'position', os.position,
                   'payment_method', os.payment_method,
                   'wallet_number', os.wallet_number_snapshot,
                   'subtotal_cents', os.subtotal_cents)
                 order by os.position) as shops
          from public.order_shops os
          left join public.shops s on s.id = os.shop_id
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

-- الفواتير اللي اتخزنت فاضية بالغل ده بتتعاد مرة واحدة من نفس الحالة الحالية.
-- بس اللي أصنافها فاضية وفي نفس الوقت ليه أصناف في الأوردر، يعني الفاتورة نفسها اتولدت ناقصة.
update public.order_bills b
   set snapshot = public._order_bill_state(b.order_id)
 where jsonb_array_length(coalesce(b.snapshot -> 'lines', '[]'::jsonb)) = 0
   and exists (select 1 from public.order_items oi where oi.order_id = b.order_id);
