-- إشارات العرض في صفحة المحل: سعر عرض، وكمية باقية، وحد التنبيه.
-- كلها أرقام المحل هو اللي بيحطها. مفيش أي حاجة بتتغير في الأسعار أو الفلوس لوحدها.

alter table public.products
    add column if not exists compare_price_cents integer check (compare_price_cents is null or compare_price_cents > 0),
    add column if not exists stock_qty integer check (stock_qty is null or stock_qty >= 0),
    add column if not exists low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0);

-- عدد اللي اتباع من كل صنف في آخر ٧ أيام من الأوردرات اللي اتسلّمت.
-- بيتقرأ للعميل عشان شارة «بيتسحب كتير» تظهر لوحدها.
create or replace function public.shop_product_sold(p_shop_id uuid, p_days integer default 7)
returns jsonb
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(jsonb_object_agg(t.product_id, t.qty), '{}'::jsonb)
      from (
        select oi.product_id, sum(oi.quantity)::int as qty
          from public.order_items oi
          join public.orders o on o.id = oi.order_id
         where o.status = 'delivered'
           and o.created_at >= now() - make_interval(days => greatest(coalesce(p_days, 7), 1))
           and oi.product_id in (select id from public.products where shop_id = p_shop_id)
         group by oi.product_id
      ) t;
$function$;

grant execute on function public.shop_product_sold(uuid, integer) to authenticated, anon;
