-- صفحة أصناف للرئيسية: بدل ما الرد ياخد ١٥٠ صنف مرة واحدة (٥٠ كيلو)،
-- بياخد ٢٠ صنف بس + الإجمالي، والباقي بينزل وانت بتنزل.
-- الحقول: اللي الكارت بيرسمها + اللي السلة محتاجاه. الوصف والتواريخ والترتيب
-- مش محتاجين في الرئيسية (الوصف بيتستخدم في البحث، فالبحث بيتم على السيرفر).
create or replace function public.home_items(
    p_limit integer default 20,
    p_offset integer default 0,
    p_search text default null
) returns jsonb
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
with me as (
  select p.id, p.is_test, p.role, p.also_customer
  from public.profiles p where p.id = auth.uid()
),
z as (
  select z.id from public.zones z
  where z.is_active
    and coalesce((select me.role::text = 'customer' or coalesce(me.also_customer, false) from me), false)
  order by z.created_at asc limit 1
),
sh as (
  select s.id, s.name
  from public.shops s join z on s.zone_id = z.id
  where s.review_status = 'approved'
    and s.is_test = coalesce((select is_test from me), false)
    and exists (select 1 from public.products p where p.shop_id = s.id and p.is_available)
),
needle as (
  select nullif(lower(btrim(coalesce(p_search, ''))), '') as q
),
hit as (
  select p.id, p.shop_id, p.category, p.name, p.price_cents, p.image_url,
         p.is_available, p.compare_price_cents, p.stock_qty, p.cook_days,
         p.prep_minutes, p.low_stock_threshold, p.price_updated_at
  from public.products p
  join sh on p.shop_id = sh.id
  cross join needle n
  where p.is_available
    and (n.q is null
         or lower(p.name) like '%' || n.q || '%'
         or lower(coalesce(p.description, '')) like '%' || n.q || '%'
         or lower(sh.name) like '%' || n.q || '%')
  order by p.sort_order asc, p.name asc
)
select jsonb_build_object(
  'total', (select count(*) from hit),
  'items', coalesce((
    select jsonb_agg(to_jsonb(h))
    from (select * from hit limit greatest(1, least(coalesce(p_limit, 20), 50)) offset greatest(0, coalesce(p_offset, 0))) h
  ), '[]'::jsonb)
)
$function$;

revoke all on function public.home_items(integer, integer, text) from public, anon;
grant execute on function public.home_items(integer, integer, text) to authenticated;
