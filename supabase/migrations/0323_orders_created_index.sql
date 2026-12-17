-- 0323 — فهرس على `orders.created_at`.
--
-- ليه: `orders` كان فيه فهارس على `placed_at` و`customer_id` و`status` و`code`،
-- ومفيش ولا واحد على `created_at` — وأغلب الشاشات بتسأل
-- `order=created_at.desc&limit=N`. النتيجة: seq scan + sort على الجدول كله.
--
-- القياس (EXPLAIN ANALYZE، نفس الاستعلام اللي الشاشة بتعمله):
--   مستخدم حقيقي (أوبس) — قبل: Seq Scan + Sort على ٢٦٦١ صف.
--   بعده: Index Scan using orders_created_idx · ٤٫٨ مللي.
--   وجلسة ما بتشوفش أي صف (RLS بترفض كل الصفوف): ١٦٧٨ مللي → ١٤١٦ مللي،
--   والغالب فيها نداء `can_see_order(id)` لكل صف، مش الترتيب.
--
-- إضافي بالكامل: فهرس واحد، مفيش تغيير في أي جدول أو دالة.

create index if not exists orders_created_idx on public.orders (created_at desc);
