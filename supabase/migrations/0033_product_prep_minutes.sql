-- ============================================================
-- 0033 — وقت التحضير لكل صنف
-- عمود جديد على الصنف نفسه. لو فاضي، الصنف بياخد وقت المحل زي ما كان.
-- مفيش دالة فلوس أو توزيع بتقرا العمود ده، وكل الصفوف الحالية بتفضل NULL.
-- ============================================================

alter table public.products
    add column if not exists prep_minutes integer;

do $$
begin
    if not exists (select 1 from pg_constraint
                    where conname = 'products_prep_minutes_range'
                      and conrelid = 'public.products'::regclass) then
        alter table public.products
            add constraint products_prep_minutes_range
            check (prep_minutes is null or prep_minutes between 0 and 240);
    end if;
end $$;

comment on column public.products.prep_minutes is
    'Minutes to prepare this item. NULL means use shops.prep_minutes.';

notify pgrst, 'reload schema';
