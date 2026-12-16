-- 0261: عدّاد فتح شاشة البداية محتاج نوعه في القيد
--
-- ليه: reportSplashBoot بيبعت type = 'boot'، والقيد app_errors_type_check كان
-- بيسمح بـ problem/suggestion/refusal بس. النتيجة إن كل صف للعدّاد كان بيترفض
-- في الداتابيز، والدالة بترجع false في صمت — فالعدّاد فضل صفر من ساعة ما اتولد
-- في 0.4.20. اتأكد بالتجربة 16 ديسمبر 2026: صف boot اترفض بـ
--   violates check constraint "app_errors_type_check"
-- وصف problem وsuggestion اتحطوا عادي.
--
-- التريجر _app_error_route بيرجع new على طول لأي نوع غير problem،
-- فإضافة boot مش هتفتح باب تنبيهات تليجرام.
--
-- إضافي بحت: مفيش صف موجود بيتغير، والقيد الجديد بيقبل كل القديم.
alter table public.app_errors drop constraint if exists app_errors_type_check;
alter table public.app_errors add constraint app_errors_type_check
    check (type = any (array['problem'::text, 'suggestion'::text, 'refusal'::text, 'boot'::text]));
