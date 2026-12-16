-- 0191: تصنيف المحل — مطابخ البيت اللي اتحوّلت، وقيد على العمود.
--
-- 0190 صنّفت اللي اسمها ونوعها متفقين، وسابت أربعة اسمها «مطبخ» ونوعها restaurant.
-- الأربعة دول QA عملتهم الليلة كـfixtures لواجهة المحل قبل ما دور الطبّاخ
-- يبقى موجود، والاسم هو اللي كانوا بيقصدوه. فاتحوّلوا بـops_make_home_kitchen:
-- النوع بقى home_kitchen، والعنوان الحقيقي راح shop_private، والعنوان العام بقى
-- اسم المنطقة، والتليفون العام بقى null. (التحويل نفسه اتعمل بحساب الأوبس، مش
-- جوه الهجرة، لأن ops_make_home_kitchen بتشترط is_ops().)
--
-- الهجرة دي بتكمّل التصنيف وتقفل العمود: category كان نص حر من غير أي CHECK،
-- وقيمتين بس مستخدمين. قيمة غلط زي 'resturant' كانت هتقبل في السكوت والمحل
-- يختفي من شاشة بتفلتر على النص بالظبط.

-- ١) مطابخ البيت اللي لسه من غير تصنيف.
update public.shops
   set category = 'home_food', updated_at = now()
 where category is null
   and seller_kind = 'home_kitchen'
   and name like 'مطبخ%';

-- ٢) القيد، والقيم بتتقري من الداتا نفسها مش مكتوبة هنا باليد.
do $$
declare
    v_vals text[];
    v_list text;
begin
    select array_agg(distinct category order by category) into v_vals
      from public.shops where category is not null;

    if v_vals is distinct from array['home_food', 'restaurant'] then
        raise exception '0191: القيم المستخدمة في category مش اللي متوقعناها: %', v_vals;
    end if;

    select string_agg(quote_literal(c), ', ' order by c) into v_list
      from unnest(v_vals) c;

    execute 'alter table public.shops drop constraint if exists shops_category_shape';
    execute 'alter table public.shops add constraint shops_category_shape '
         || 'check (category is null or category = any (array[' || v_list || ']::text[]))';
end $$;

-- ٣) فحص إن القيد مفعّل على كل الصفوف.
do $$
begin
    if not exists (select 1 from pg_constraint
                    where conrelid = 'public.shops'::regclass
                      and conname = 'shops_category_shape'
                      and convalidated) then
        raise exception '0191: shops_category_shape مش مفعّل بالكامل';
    end if;

    if exists (select 1 from public.shops where category is null) then
        raise exception '0191: فيه محل لسه من غير تصنيف';
    end if;
end $$;
