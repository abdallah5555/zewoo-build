-- نبضة الكراش: رقم وتاريخ بس.
--
-- ليه: 0209 فتح جدول crash_reports بيقبل الكتابة من مفتاح عام عشان التطبيق
-- يقدر يقول إنه وقع قبل ما حد يسجّل دخول. لكن ولا حاجة كانت بتراقب الجدول
-- ده: نبضة الأخطاء بتقرا app_errors بس. يعني كراش قبل التركيب كان هيتسجل في
-- جدول محدش بيبص عليه، والمشكلة اللي ضيّعت الليلة تفضل موجودة في السكات.
--
-- الشكل نفسه بتاع error_pulse (0206): security definer، وترجع عدد الكراشات
-- بعد تاريخ معيّن وأحدث تاريخ. مفيش رسالة ولا شاشة ولا install_id ولا أي
-- بيانات حد — أسوأ حاجة تتسرّب لو المفتاح العمومي ده اتوزّع هي رقم وتاريخ.
create or replace function public.crash_pulse(since timestamptz default (now() - interval '15 minutes'))
returns table (crash_count bigint, newest timestamptz)
language sql
security definer
set search_path to public
as $fn$
  select count(*)::bigint as crash_count, max(created_at) as newest
  from public.crash_reports
  where created_at > since;
$fn$;

revoke all on function public.crash_pulse(timestamptz) from public;
grant execute on function public.crash_pulse(timestamptz) to anon, authenticated;
