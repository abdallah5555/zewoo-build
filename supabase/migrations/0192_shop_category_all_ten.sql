-- 0192: قيد التصنيف يتوسّع للعشرة اللي الشاشة بتعرضهم.
--
-- 0191 قفل العمود على القيمتين اللي كانت في الداتا وقتها (home_food وrestaurant)،
-- وقصده الحقيقي كان منع النص الحر ('resturant' كان هيقبل في السكوت والمحل يختفي
-- من شاشة بتفلتر على النص بالظبط). بس الـpicker في التطبيق بيعرض عشرة تصنيفات،
-- فثمانية منهم كانوا بيرجعوا 23514 على القيد ده، وصاحب البقالة ما يقدرش يخلّص
-- تسجيله أصلاً.
--
-- الهجرة دي بتوسّع القيد لقيم الـpicker العشرة، وبتسيب نفس الحماية من النص الحر.
-- مفيش قواعد شكل لكل تصنيف في 0191، فمفيش حاجة تتشال.

do $$
declare
    v_vals text[] := array[
        'restaurant', 'grocery', 'pharmacy', 'bakery', 'butcher',
        'vegetables', 'sweets', 'drinks', 'home_food', 'other'
    ];
    v_list text;
begin
    select string_agg(quote_literal(c), ', ' order by c) into v_list
      from unnest(v_vals) c;

    execute 'alter table public.shops drop constraint if exists shops_category_shape';
    execute 'alter table public.shops add constraint shops_category_shape '
         || 'check (category is null or category = any (array[' || v_list || ']::text[]))';

    if not exists (select 1 from pg_constraint
                    where conrelid = 'public.shops'::regclass
                      and conname = 'shops_category_shape'
                      and convalidated) then
        raise exception '0192: shops_category_shape مش مفعّل بالكامل';
    end if;
end $$;
