-- 0221: لستة المناديب في ops ما تعرضش حساب مش مندوب.
--
-- QA لاحظ إن ٢٠١٠٠٠٠٠٩٩٠٧ «تطابق QA» ظاهر في لستة المناديب وهو بيدخل كعميل.
-- السبب: ops_couriers بتقرا من couriers وتوصل بالبروفايل، بس ما بتسألش عن
-- الدور. حساب اتجرب عليه دور المندوب ساب صف في couriers، واللستة فضلت
-- تعرضه. الصف نفسه ما بنمسحهوش (مش شغلنا نمسح بيانات)، بنسأل عن الدور.

CREATE OR REPLACE FUNCTION public.ops_couriers()
 RETURNS TABLE(profile_id uuid, full_name text, phone text, is_available boolean, is_suspended boolean, review_status text, rating_avg numeric, rating_count integer, capacity_stops integer, open_cash_cents integer, cancelled_debt_cents integer, earnings_open_cents integer, earnings_settled_cents integer, active_orders integer, delivered_orders integer, last_seen_at timestamp with time zone, created_at timestamp with time zone, availability_changed_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
    perform public._ops_guard();
    return query
    select k.profile_id, p.full_name, p.phone, k.is_available, k.is_suspended, k.review_status,
           k.rating_avg, k.rating_count, k.capacity_stops,
           public.courier_open_cash_cents(k.profile_id),
           public.courier_cancelled_debt_cents(k.profile_id),
           public._courier_earnings_open_cents(k.profile_id),
           public._courier_earnings_settled_cents(k.profile_id),
           coalesce((select count(distinct o.id)::int from public.orders o
                      where o.courier_id = k.profile_id
                        and o.status in ('assigned', 'picking_up', 'delivering')), 0),
           coalesce((select count(*)::int from public.orders o
                      where o.courier_id = k.profile_id and o.status = 'delivered'), 0),
           (select cl.seen_at from public.courier_locations cl where cl.courier_id = k.profile_id) as last_seen_at, k.created_at,
           k.availability_changed_at
      from public.couriers k join public.profiles p on p.id = k.profile_id
     -- اللي دوره مش مندوب ما يظهرش في لستة المناديب. صف في couriers لوحده
     -- مش دليل: حساب عميل اتجرب عليه المندوب ساب صف، واللستة كانت بتعرضه
     -- كمندوب، وده بيخلي الشغل يتوزع على حد مش موجود.
     where p.role = 'courier'
     order by k.created_at desc;
end $function$
