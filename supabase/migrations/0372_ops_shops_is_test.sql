-- 0372: صفحة المحلات عند الأوبس بتعرف المحل التجريبي من الحقيقي.
-- القرار (main، ١٩ ديسمبر): فلتر «إخفاء التجريبي» شغال افتراضيًا في شاشة المحلات،
-- وعدّاد صغير يقول كام تجريبي مخفي. عشان ده يشتغل، ops_shops لازم ترجّع is_test.
--
-- الدالة بترجّع TABLE بأعمدة ثابتة، فإضافة عمود محتاجة drop + create (مش
-- create or replace). مفيش أي صف بيانات بيتغير، والصلاحيات بتترجع زي ما كانت.

drop function if exists public.ops_shops(text);

CREATE OR REPLACE FUNCTION public.ops_shops(p_search text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, name text, category text, is_open boolean, phone text, address_text text, review_status text, rating_avg numeric, rating_count integer, orders_count integer, products_count integer, members_count integer, is_test boolean, created_at timestamp with time zone, open_changed_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
    perform public._ops_guard();
    return query
    select s.id, s.name, s.category, s.is_open, coalesce((select sp.phone from public.shop_private sp where sp.shop_id = s.id), s.phone), coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = s.id), s.address_text),
           s.review_status,
           coalesce((select round(avg(r.stars)::numeric, 2) from public.shop_ratings r where r.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.shop_ratings r where r.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.order_shops os where os.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.products p where p.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.shop_members m where m.shop_id = s.id), 0),
           s.is_test,
           s.created_at,
           s.open_changed_at
      from public.shops s
     where (p_search is null or p_search = '' or s.name ilike '%' || p_search || '%' or coalesce((select sp.phone from public.shop_private sp where sp.shop_id = s.id), s.phone) ilike '%' || p_search || '%')
     order by s.created_at desc;
end $function$;

grant execute on function public.ops_shops(text) to authenticated;
