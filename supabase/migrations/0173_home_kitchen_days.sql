-- 0173: المطبخ البيتي، وأيام الطبخ على الصنف، والعدد بتاريخه.
--
-- ١. shops.seller_kind: مطعم أو مطبخ بيتي، والافتراضي مطعم. ده اللي بيطلع عليه
--    لافتة «أكل بيتي» والشريط على الكارت، ومش داخل في الترتيب.
-- ٢. products.cook_days: أيام الأسبوع اللي بتطبخ فيها الصنف، null معناها كل يوم.
--    الرقم بنفس اتفاقية extract(dow) وDate.getDay() في الجافاسكريبت:
--    ٠ الحد، ١ الاتنين، ٢ التلات، ٣ الأربع، ٤ الخميس، ٥ الجمعة، ٦ السبت.
-- ٣. product_days: صف لكل صنف لكل يوم بالتاريخ. العدد بيترجع صفر بكرة لأن بكرة
--    صف تاني، مش لأن حاجة افتكرت تصفّره. وqty_sold مش بيتعدى qty_total أبداً،
--    و«مش النهاردة» يا إما closed أو يوم مش موجود في cook_days.

alter table public.shops
    add column if not exists seller_kind text not null default 'restaurant';

alter table public.shops
    drop constraint if exists shops_seller_kind_check;
alter table public.shops
    add constraint shops_seller_kind_check
    check (seller_kind in ('restaurant', 'home_kitchen'));

comment on column public.shops.seller_kind is
    'restaurant = مطعم، home_kitchen = مطبخ بيتي. الافتراضي restaurant عشان كل المحلات الموجودة تفضل زي ما هي.';

alter table public.products
    add column if not exists cook_days smallint[];

alter table public.products
    drop constraint if exists products_cook_days_check;
alter table public.products
    add constraint products_cook_days_check
    check (cook_days is null
           or (cardinality(cook_days) > 0
               and cook_days <@ array[0,1,2,3,4,5,6]::smallint[]));

comment on column public.products.cook_days is
    'أيام الطبخ بأرقام extract(dow): 0=الحد ... 6=السبت. null = كل يوم. مصفوفة فاضية مرفوضة.';

create table if not exists public.product_days (
    product_id uuid        not null references public.products(id) on delete cascade,
    day        date        not null,
    qty_total  integer     not null default 0 check (qty_total >= 0),
    qty_sold   integer     not null default 0 check (qty_sold >= 0),
    closed     boolean     not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (product_id, day),
    constraint product_days_sold_le_total check (qty_sold <= qty_total)
);

comment on table public.product_days is
    'عدد الطبخ بتاريخه. صف لكل صنف لكل يوم؛ مفيش عدّاد اسمه «النهاردة» بيتصفّر.';
comment on column public.product_days.qty_sold is
    'بيتكتب من مسار الأوردر. المحل بيعدّل qty_total و closed بس (الصلاحيات مقيّدة بالعمود).';

create index if not exists product_days_day_idx on public.product_days (day);

alter table public.product_days enable row level security;

-- نفس نمط products: قراءة للكل، وكتابة للأوبس أو لمن عنده صلاحية تعديل أصناف المحل.
drop policy if exists product_days_read on public.product_days;
create policy product_days_read on public.product_days
    for select to authenticated using (true);

drop policy if exists product_days_write on public.product_days;
create policy product_days_write on public.product_days
    for all to authenticated
    using (public.is_ops()
           or public.shop_has_perm((select p.shop_id from public.products p where p.id = product_id),
                                   'edit_products'))
    with check (public.is_ops()
           or public.shop_has_perm((select p.shop_id from public.products p where p.id = product_id),
                                   'edit_products'));

-- anon مش بيدخل، والمحل مايعدّلش qty_sold بإيده.
-- revoke من authenticated كمان ضروري: الجداول الجديدة بتاخد كل الصلاحيات
-- افتراضي، وgrant على أعمدة معيّنة مش بيشيل update على الجدول كله. من غير
-- السطر ده المحل يقدر يكتب qty_sold زي ما اتجرب ونجح.
revoke all on public.product_days from anon;
revoke all on public.product_days from authenticated;
grant select, insert, delete on public.product_days to authenticated;
grant update (qty_total, closed, updated_at) on public.product_days to authenticated;

-- ============================================================
-- اللي لسه ناقص قبل ما «من البيت» تبقى كاملة (مكتوب هنا عشان ما يتنسيش):
--
-- ١. تصحيح qty_sold بإيد الأوبس. الصلاحية على العمود مقفولة على الكل بما فيهم
--    الأوبس، فلما الطبّاخة تغلط في العد أول مرة لازم تبقى فيه دالة
--    (security definer) بتكتب سطر تدقيق بمين غيّر الرقم ومن كام لكام. عدّاد
--    بيبيع بيتغيّر من غير أثر = رقم بيبطّل يفسّر نفسه.
-- ٢. qty_sold نفسه بيتكتب من مسار الأوردر بس (سيرفر). أي كتابة من الكلاينت
--    بترجع 42501، وده مقصود.
-- ============================================================
