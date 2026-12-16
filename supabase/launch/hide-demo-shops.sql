-- تنضيف قبل الإطلاق: المحلات التجريبية تختفي من قايمة العملاء.
--
-- ده مش ملف migration عن قصد: ما بيتنفذش لوحده. القايمة اللي تحت محتاجة عين
-- واحدة قبل ما تتشغّل، عشان ما نخبيش محل حقيقي بالغلط.
--
-- الميكانيزم موجود أصلاً ومش محتاج كود جديد:
--   * shops.is_test (migration 0199) وبيتقرا في src/lib/shops.ts:181
--     (.eq('is_test', false))، فالقايمة اللي بيشوفها العميل بتستثنيهم.
--   * الشاشات التانية (لوحة المحل، الإدارة، تقارير العميل عن أوردر قديم) ما
--     بتتأثرش، فالمحل التجريبي بيفضل شغال لو حد فتحه بلينك.
--
-- اللي تحت اتقرا من الداتابيز يوم 2026-12-15 17:27 UTC. الأسماء اللي فيها
-- «اختبار» أو «تجربة» أو «الفيلم» هي المرشحين.
--
-- اللي سايبناه على حاله (شكلها محلات حقيقية أو محتاجة قرار):
--   مطعم البركة · مطعم الشرق · مطعم النور · مطعم الهدى · مطبخ أم ياسين · مطعم أبو طارق
--   (مطعم الشرق 7970e770 هو محل التصوير، وقرار إخفاءه مش قرار تنضيف.)
--
-- لو أي سطر تحت مش عايز تخبيه، امسحه قبل التشغيل.

begin;

update public.shops
   set is_test = true,
       updated_at = now()
 where is_test is false
   and id in (
     '3f6f62d8-f565-48eb-a540-d661e063dffc', -- مطبخ اختبار ١ — تجربة
     '2967d301-e8ec-4185-bf2d-37b24de0af6a', -- مطبخ الفيلم أ
     '32c8e75d-a9b1-4887-9ea2-06ae1593fba4', -- مطعم الفيلم ج
     '00e7d2dd-a146-4220-b916-02f7e39228a0', -- مطبخ أم ياسين ب (نسخة تجربة من مطبخ أم ياسين)
     '516fe192-16f9-4340-9d79-6c9855be28bd', -- مطبخ خالة د (لسه pending، مش منشور)
     '6daf7b5a-4280-4273-84c5-835001608c6f'  -- محل اختبار QA (صاحبه اسمه «محل اختبار QA 2» — محل واحد مش اتنين)
   );


-- ——— اللي اتضاف في ١٦ ديسمبر بأمره ———
--
-- الأوردر ed3e91ba-2579-4322-97ac-57be96f2850f (#45UM) والمندوب
-- 57238ef4-b425-4bab-9b46-ba1182685201 («مندوب اختبار الدخول»).
--
-- الحقيقة اللي لازم تتقال قبل التشغيل: **مفيش ميكانيزم إخفاء لا للأوردر ولا
-- للمندوب.** العمود is_test موجود في shops بس. أقرب حاجة للمندوب هي
-- couriers.is_suspended (موجود، وبيترجع في ثانية)، بس ده **بيوقف** المندوب
-- ومش بيخفيه من قايمة الإدارة — القايمة بتقرا profiles وتجيب حالة المندوب
-- جنبها. والأوردر ملغي أصلاً، فمش في أي قايمة شغل نشطة؛ بيبان في السجل
-- والتقارير بس.
--
-- عشان كده السطرين دول **معلّقين**، ومش هيتنفذوا غير لما يتقال إيه المطلوب
-- بالظبط: إيقاف المندوب (متاح دلوقتي)، ولا إخفاء حقيقي (محتاج عمود is_test
-- على couriers/orders + فلترة في الشاشات، وده كود وبناء).
--
-- update public.couriers
--    set is_suspended = true,
--        suspended_at = now(),
--        suspended_reason = 'حساب اختبار قبل الإطلاق'
--  where profile_id = '57238ef4-b425-4bab-9b46-ba1182685201'
--    and is_suspended is false;

-- التحقق قبل الـcommit: القايمة دي هي اللي العميل هيشوفها بعد التنضيف.
select id, name, category, is_test, review_status
  from public.shops
 order by is_test, name;

-- الحاجات التلاتة التانية اللي طلبها، بحالتها دلوقتي (قراءة بس، مفيش تعديل):
select 'order' as kind, o.id::text, o.code as label, o.status as state, null::boolean as is_test
  from public.orders o where o.id = 'ed3e91ba-2579-4322-97ac-57be96f2850f'
union all
select 'courier', c.profile_id::text, p.full_name, coalesce(c.review_status,'?') || ' / suspended=' || coalesce(c.is_suspended::text,'?'), null::boolean
  from public.couriers c join public.profiles p on p.id = c.profile_id
 where c.profile_id = '57238ef4-b425-4bab-9b46-ba1182685201'
union all
select 'shop', s.id::text, s.name, coalesce(s.review_status,'?'), s.is_test
  from public.shops s where s.id = '6daf7b5a-4280-4273-84c5-835001608c6f';

-- لو الرقم اللي طلع غلط: rollback; بدل commit;
commit;
