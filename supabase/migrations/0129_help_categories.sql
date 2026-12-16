-- 0129: تصنيفات المساعدة بقت ستة.
--
-- المحتوى الجديد فيه مقالات لقائد الأسطول والإدارة، والقيد القديم كان بيسمح
-- بأربعة بس (shop/courier/customer/general)، فأي إدخال جديد كان بيقع.
-- الشاشة في التطبيق أصلاً بتعرض: محل · مندوب · عميل · قائد أسطول · الإدارة · عام.
--
-- القيد بقى بيسمح بـ captain و ops كمان. الصفوف الموجودة (١٠٢ مقالة) زي ما هي،
-- ومفيش دالة بتتحقق من التصنيف غير القيد نفسه؛ help_search بتدور في كل حاجة
-- مفعّلة من غير ما تفلتر بالتصنيف.

begin;

alter table public.help_articles drop constraint if exists help_articles_category_check;
alter table public.help_articles
    add constraint help_articles_category_check
    check (category in ('shop', 'courier', 'customer', 'general', 'captain', 'ops'));

notify pgrst, 'reload schema';
commit;
