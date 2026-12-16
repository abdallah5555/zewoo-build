-- 0137: مين يقدر يقرا الأوردر — صلاحية «الأوردرات» مش مجرد عضوية
-- ليه: العضو اللي صلاحية الأوردرات مقفولة عليه كان لسه بيقرا قايمة أوردرات
-- المحل، والقايمة فيها اسم العميل وعنوانه وتليفونه. الصلاحية كانت بتمنعه
-- يعمل حاجة، مش تمنعه يشوف. هنا نقفل القراءة كمان.
--
-- اللي بيفضل زي ما هو: العميل بيشوف أوردره، الكوري بيشوف اللي معاه أو
-- اللي جاله عرض عليه، الأوبس بيشوف كل حاجة، وصاحب المحل دايمًا بيشوف
-- (shop_has_perm بترجّع true لصاحب المحل على طول).

create or replace function public.can_see_order_shop(p_order_shop_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (
        select 1 from public.order_shops os
        join public.orders o on o.id = os.order_id
        where os.id = p_order_shop_id
          and (o.customer_id = auth.uid()
               or o.courier_id = auth.uid()
               or public.shop_has_perm(os.shop_id, 'orders')
               or public.has_live_offer(o.id))
    )
$$;

create or replace function public.can_see_order(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (
        select 1 from public.orders o
        where o.id = p_order_id
          and (o.customer_id = auth.uid()
               or o.courier_id = auth.uid()
               or exists (select 1 from public.order_shops os
                           where os.order_id = o.id
                             and public.shop_has_perm(os.shop_id, 'orders'))
               or public.has_live_offer(o.id))
    )
$$;

-- صور ومحادثات الإثبات: نفس الشرط.
drop policy if exists order_proof_messages_read on public.order_proof_messages;
create policy order_proof_messages_read on public.order_proof_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
       where o.id = order_proof_messages.order_id
         and (o.customer_id = auth.uid()
              or o.courier_id = auth.uid()
              or is_ops()
              or exists (select 1 from public.order_shops os
                          where os.order_id = o.id
                            and shop_has_perm(os.shop_id, 'orders')))
    )
  );

-- الفلوس تفضل مربوطة بـtoday_money مش بالأوردرات: اللي بيشوف فلوس النهارده
-- لازم يشوفها حتى لو مش مسموح له يفتح الأوردرات. (كانت معتمدة على
-- can_see_order_shop، فكانت هتقفل بالغلط.)
drop policy if exists cash_ledger_read on public.cash_ledger;
create policy cash_ledger_read on public.cash_ledger
  for select to authenticated
  using (
    courier_id = auth.uid()
    or is_ops()
    or (order_shop_id is not null and is_order_shop_perm(order_shop_id, 'today_money'))
  );

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments
  for select to authenticated
  using (
    is_ops()
    or can_see_order_shop(order_shop_id)
    or (order_shop_id is not null and is_order_shop_perm(order_shop_id, 'today_money'))
  );
