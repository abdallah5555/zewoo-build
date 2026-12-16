-- 0250: نفس حساب _shop_open_now لكن لمجموعة محلات في نداء واحد.
--
-- ليه: القايمة الرئيسية ونتايج البحث بيعرضوا عشرات المحلات. نداء لكل محل
-- (shop_open_now) معناه عشرات الرحلات، وأول واحد يفشل يخلي الشاشة تقول
-- «مش عارف» عن الكل. الدالة دي بترجّع الحالة لكل محل في صف واحد.
--
-- إضافة صافية: مفيش تعديل على 0217 ولا على الحارس.

create or replace function public.shops_open_now(p_ids uuid[])
returns table (shop_id uuid, open_now boolean)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select s.id as shop_id, public._shop_open_now(s.id) as open_now
    from public.shops s
   where s.id = any(p_ids);
$$;

revoke all on function public.shops_open_now(uuid[]) from public;
grant execute on function public.shops_open_now(uuid[]) to authenticated;
