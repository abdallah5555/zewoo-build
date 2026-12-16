-- 0262: مسودات مركز المساعدة ما تتقراش من بره — والأوبس تفضل شايفاها.
--
-- ليه: سياسة القراءة كانت using (true) على دور public، فأي زائر من غير تسجيل
-- دخول كان بيقرا 208 مقالة غير مفعّلة (مسودات لسه ما اتنشرتش). الفحص
-- supabase/tests/rls_matrix.sql لقط ده.
--
-- الإصلاح مش «اقفلها للكل»: الأوبس محتاجة تشوف المسودات عشان تديرها. فبقى
-- فيه سياستين: الزائر والمستخدم العادي بيشوفوا المفعّل بس، والأوبس بتشوف الكل.
-- الاتنين PERMISSIVE، فالناتج = اتحاد الشرطين.
drop policy if exists help_articles_read on public.help_articles;
create policy help_articles_read on public.help_articles
    for select to public
    using (is_active);

drop policy if exists help_articles_read_ops on public.help_articles;
create policy help_articles_read_ops on public.help_articles
    for select to authenticated
    using (public.is_ops());
