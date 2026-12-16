-- لينك الإشعار بيفتح محادثة الأوبس على الويب على طول.
-- صفحة التحويل اللي بتفتح التطبيق (app/(public)/go.tsx) مستنية أول نشر للويب،
-- وده مش بيحصل من السيرفر، فالشغّال دلوقتي هو لينك المحادثة نفسه.
create or replace function public._ops_tg_app_link(p_phone text)
returns text
language sql
immutable
as $$
    select 'https://delivery-60l.pages.dev/admin/whatsapp/' || regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
$$;
