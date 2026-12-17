-- 0290_courier_active_orders.sql
-- قاعدة واحدة لـ«طلبات معاك»: كل أوردر `courier_id = المندوب` وحالته مش
-- مسلّمة ومش ملغية. لو أوردر اختفى من الشاشة يبقى إما اتسلّم أو اتلغى —
-- مفيش حالة تالتة.
--
-- ليه: أوردر طرد فضل `delivering` ومندوبه مش شايفه في «طلبات معاك»، فالعميل
-- استنى ومحدش عرف يقفله. الشاشة كانت بتجيب الأوردر بشرط مكتوب في التطبيق،
-- والقاعدة بقت في السيرفر ومكان واحد.
create or replace function public.courier_active_orders()
returns setof public.orders
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select o.*
    from public.orders o
   where o.courier_id = auth.uid()
     and o.status not in ('delivered', 'cancelled', 'failed')
   order by o.assigned_at nulls last, o.created_at;
$function$;

revoke all on function public.courier_active_orders() from public;
grant execute on function public.courier_active_orders() to authenticated;
