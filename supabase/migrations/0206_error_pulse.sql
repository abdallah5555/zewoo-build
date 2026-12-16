-- نبضة الأخطاء: رقم وتاريخ بس.
--
-- ليه: عايزين تنبيه لما يحصل خطأ، من غير ما مفتاح عمومي (المفتاح اللي في
-- حزمة الويب) يقدر يقرا محتوى app_errors. الدالة دي security definer وبترجع
-- عدد الأخطاء بعد تاريخ معيّن وأحدث تاريخ — مفيش رسالة ولا شاشة ولا بيانات
-- حد. لو المفتاح ده اتوزّع، أسوأ حاجة تتسرّب هي رقم.
create or replace function public.error_pulse(since timestamptz default (now() - interval '15 minutes'))
returns table (err_count bigint, newest timestamptz)
language sql
security definer
set search_path = public
as $fn$
  select count(*)::bigint as err_count, max(created_at) as newest
  from public.app_errors
  where created_at > since;
$fn$;

revoke all on function public.error_pulse(timestamptz) from public;
grant execute on function public.error_pulse(timestamptz) to anon, authenticated;
