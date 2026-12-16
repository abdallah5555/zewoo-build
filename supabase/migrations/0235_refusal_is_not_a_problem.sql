-- رفض مقصود لدور أو صلاحية بيتسجّل بهدوء، مش كعطل.
-- ٥٥٤ من ٦٥٧ صف في app_errors كانوا NOT_A_COURIER — حساب مش مندوب فتح شاشة
-- المندوب، والتطبيق ردّه صح. ده مش عطل، وعدّه كعطل خلّى كل رقم في الجدول
-- مضلّل، وخلّى التنبيه يبان وكأن فيه مشكلة مناديب مستمرة.
-- النوع الجديد 'refusal' بيتسجّل ويتعدّ، لكن _app_error_route بتنبّه على
-- 'problem' بس — فالضجيج بيقل من غير ما الحالة تختفي من الإحصاء.
alter table public.app_errors drop constraint if exists app_errors_type_check;
alter table public.app_errors
  add constraint app_errors_type_check
  check (type = any (array['problem'::text, 'suggestion'::text, 'refusal'::text]));
