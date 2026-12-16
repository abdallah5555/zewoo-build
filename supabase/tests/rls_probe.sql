-- فحص الصلاحيات لكل دور، بالقراءة بس، وجوه معاملة بتترجع.
--
-- ليه: أخطر حاجة في التطبيق ده مش خطأ ظاهر، هي صف واحد بيتقرا وهو مش بتاع صاحبه
-- ومحدش واخد باله. الفحص ده بيدخل بدور حقيقي (shop / courier / customer /
-- captain / ops) وبيقرا الجداول الحساسة، وبيجاوب على سؤال واحد: الدور ده شايف
-- حاجة مش بتاعته؟
--
-- طريقة التشغيل (psql، بمفتاح قاعدة البيانات، مش من التطبيق):
--   psql "$DB_URL" -v uid="'<profile uuid>'" -f supabase/tests/rls_probe.sql
-- أو حط الـuuid مكان :uid في الملف وشغّله على أي عميل.
--
-- ممنوع أي كتابة أو حذف هنا. كل حاجة جوه BEGIN … ROLLBACK.

begin;

-- الدور الحقيقي: نفس الشكل اللي PostgREST بيبعته، فالدوال اللي بتقرا auth.uid()
-- و my_role() بتشتغل زي ما بتشتغل في التطبيق بالظبط.
select set_config(
  'request.jwt.claims',
  json_build_object('sub', :uid, 'role', 'authenticated')::text,
  true
);
set local role authenticated;

-- ١) الجداول الحساسة: كام صف بيشوفه الدور ده.
select 'orders' as t, count(*)::int as n from public.orders
union all select 'order_shops', count(*)::int from public.order_shops
union all select 'order_items', count(*)::int from public.order_items
union all select 'order_bills', count(*)::int from public.order_bills
union all select 'order_codes', count(*)::int from public.order_codes
union all select 'order_events', count(*)::int from public.order_events
union all select 'payments', count(*)::int from public.payments
union all select 'cash_ledger', count(*)::int from public.cash_ledger
union all select 'profiles', count(*)::int from public.profiles
union all select 'couriers', count(*)::int from public.couriers
union all select 'courier_identity', count(*)::int from public.courier_identity
union all select 'documents', count(*)::int from public.documents
union all select 'customer_addresses', count(*)::int from public.customer_addresses
union all select 'shop_private', count(*)::int from public.shop_private
union all select 'shops', count(*)::int from public.shops
union all select 'courier_locations', count(*)::int from public.courier_locations
union all select 'push_tokens', count(*)::int from public.push_tokens
union all select 'app_errors', count(*)::int from public.app_errors;

-- ٢) أهم سؤال: في صفوف تابعة لأوردرات مش من حقه يشوفها؟
--    كل واحد من دول لازم يطلع صفر.
select 'events_on_invisible_orders' as k, count(*)::int as n
  from public.order_events e where e.order_id not in (select id from public.orders)
union all select 'payments_on_invisible_orders', count(*)::int
  from public.payments p where p.order_id not in (select id from public.orders)
union all select 'items_on_invisible_orders', count(*)::int
  from public.order_items i where i.order_id not in (select id from public.orders)
union all select 'ledger_on_invisible_orders', count(*)::int
  from public.cash_ledger c where c.order_id is not null and c.order_id not in (select id from public.orders)
union all select 'push_tokens_not_mine', count(*)::int
  from public.push_tokens t where t.profile_id <> auth.uid()
union all select 'addresses_not_mine', count(*)::int
  from public.customer_addresses a where a.profile_id <> auth.uid()
union all select 'documents_not_mine', count(*)::int
  from public.documents d where d.profile_id is not null and d.profile_id <> auth.uid()
union all select 'identity_not_mine', count(*)::int
  from public.courier_identity i where i.profile_id <> auth.uid()
union all select 'locations_not_mine', count(*)::int
  from public.courier_locations l where l.courier_id <> auth.uid();

-- ٣) حقول مش بتتقرا من أي دور غير الإدارة. لو الدالة دي رجعت أي صف، يبقى في
--    تسريب: مش المفروض مفتاح عمومي يوصل لجدول الكراشات ولا لكتالوج الأسعار.
select 'crash_reports_readable' as k, count(*)::int as n from public.crash_reports
union all select 'app_settings_readable', count(*)::int from public.app_settings
union all select 'whatsapp_messages_readable', count(*)::int from public.whatsapp_messages;

rollback;
