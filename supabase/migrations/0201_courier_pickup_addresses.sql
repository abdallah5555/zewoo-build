-- المندوب كان بياخد اسم المحل ولوجوهو وتليفونه وبس — مفيش أي عنوان في أي
-- استعلام في مساره. لمطعم ده بيعدّي، لكن مطبخ البيت عنوانه في shop_private
-- (والداتابيز بترفض تحطه في الصف العام)، فالمندوب مكانش يعرف يوصل.
--
-- القاعدة: العنوان الكامل بيتفتح للمندوب اللي شايل الأوردر بس، بعد ما ياخده،
-- ومش بيرجع في أي قايمة مفتوحة. الدالة دي هي المكان الوحيد اللي بتفتحه.
create or replace function public.courier_pickup_addresses(p_order_ids uuid[])
returns table (order_id uuid, shop_id uuid, address_text text, phone text)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select o.id,
           os.shop_id,
           coalesce(sp.address_text, s.address_text) as address_text,
           coalesce(sp.phone, s.phone) as phone
      from public.orders o
      join public.order_shops os on os.order_id = o.id
      join public.shops s on s.id = os.shop_id
      left join public.shop_private sp on sp.shop_id = s.id
     where o.id = any(p_order_ids)
       and o.courier_id = auth.uid()
       and o.status not in ('delivered', 'cancelled', 'failed')
$function$;

comment on function public.courier_pickup_addresses(uuid[]) is
  'عنوان استلام المحل للمندوب اللي شايل الأوردر بس. مش بيرجع في أي feed قبل الاستلام.';

revoke all on function public.courier_pickup_addresses(uuid[]) from public;
grant execute on function public.courier_pickup_addresses(uuid[]) to authenticated;
