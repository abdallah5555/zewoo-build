-- 0178: أعمدة مركز المساعدة الجديدة، وقسم «من البيت» في القيد.
--
-- المحتوى بيكبر من 181 لـ212 صف، ومعاه أربع حقائق الجدول ما بيشيلهاش: الدور
-- اللي السؤال بيخصه، ورقم السؤال الظاهر بالعربي واللاتيني، واسم القسم، وملاحظة.
-- والقسم الجديد home كان بيترفض من help_articles_category_check، فبيتضاف للقائمة
-- في نفس الملف عشان البيلد يستنى حاجة واحدة مش اتنين.
--
-- إضافي بس: مفيش حذف ولا تعديل على أي صف موجود.

alter table public.help_articles
    add column if not exists role          text not null default 'all',
    add column if not exists section_title text,
    add column if not exists number        text,
    add column if not exists number_ar     text,
    add column if not exists note          text;

create index if not exists help_articles_role_active_idx
    on public.help_articles (role, is_active);

alter table public.help_articles drop constraint if exists help_articles_category_check;
alter table public.help_articles add constraint help_articles_category_check
    check (category = any (array['shop'::text, 'courier'::text, 'customer'::text,
                                 'general'::text, 'captain'::text, 'ops'::text, 'home'::text]));

-- القراءة بعد التطبيق:
--   1. عدد الصفوف لسه 181، وكلهم role = 'all'، ومفيش صف role فاضي.
--   2. القيد بيقبل home: إدخال صف بـcategory='home' بينجح.
