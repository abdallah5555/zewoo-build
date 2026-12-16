-- 0249: نسخة عامة من _shop_open_now عشان الشاشة تسأل السيرفر بدل ما تحسب بنفسها.
--
-- 0217 بنت _shop_open_now (بتوقيت القاهرة، وبتفهم المواعيد اللي بتعدّي نص الليل،
-- وبتاخد بالها من open_override_on)، بس الدالة خاصة (_). الشاشة محتاجة نفس
-- الحساب بالظبط: أي حساب في الواجهة ممكن يختلف عن اللي الحارس بيطبّقه، وساعتها
-- المحل يشوف «مفتوح» والطلبات بتترفض. فبنسأل الدالة نفسها.
--
-- إضافة صافية: مفيش تعديل على 0217 ولا على الحارس ولا على أي صف.

create or replace function public.shop_open_now(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select public._shop_open_now(p_shop_id);
$$;

revoke all on function public.shop_open_now(uuid) from public;
grant execute on function public.shop_open_now(uuid) to authenticated;
