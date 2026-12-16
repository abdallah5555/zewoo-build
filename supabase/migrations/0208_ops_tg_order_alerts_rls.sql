-- 0208: ops_tg_order_alerts كانت الجدول الوحيد اللي فات من النمط.
--
-- 0102_order_alerts.sql عملت الجدول من غير RLS ومن غير revoke. 0001_init.sql
-- عملت revoke على الجداول اللي كانت موجودة وقتها بس، والجداول الجديدة بتاخد
-- الصلاحيات الافتراضية بتاعة Supabase، فـanon وauthenticated كان ليهم
-- SELECT/INSERT/UPDATE/DELETE عليها. اتأكدنا من الداتابيز الحية: relrowsecurity
-- = false، والمفاتيح التانية كانت بتقرا الجدول فعلاً (وتمسح منه).
--
-- الجدول ده سجل داخلي: بيمنع إن نفس الأوردر يتبعت عنه تنبيه تليجرام مرتين.
-- مفيش أي عميل (تطبيق عميل/محل/مندوب/أوبس) محتاج يقراه أو يكتب فيه. اللي
-- بيكتب فيه هي public._ops_tg_stale_orders، وهي SECURITY DEFINER ومالكها
-- postgres، فبتشتغل بصلاحيات المالك ومش متأثرة بالـrevoke.
alter table public.ops_tg_order_alerts enable row level security;

revoke all on public.ops_tg_order_alerts from anon;
revoke all on public.ops_tg_order_alerts from authenticated;
revoke all on public.ops_tg_order_alerts from public;
