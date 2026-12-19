-- 0367: نوع البائع التالت — «حاجات من البيت» (منتجات مش أكل).
-- قرار عبدالله (١٩ ديسمبر): الأقسام في الرئيسية تبقى الكل / أكل بيتي / حاجات من البيت.
-- الهجرة دي بتوسّع القيمة المسموحة بس؛ مفيش أي صف بيتغير ومفيش فلوس بتتلمس.
-- شروط الشهادة الصحية بتفضل على home_kitchen لوحدها (0294/0319) — الحاجات مش أكل.

alter table public.shops
    drop constraint if exists shops_seller_kind_check;

alter table public.shops
    add constraint shops_seller_kind_check
    check (seller_kind in ('restaurant', 'home_kitchen', 'home_goods')) not valid;

alter table public.shops validate constraint shops_seller_kind_check;

comment on column public.shops.seller_kind is
    'restaurant = مطعم، home_kitchen = مطبخ بيتي (أكل)، home_goods = حاجات من البيت (منتجات مش أكل).';
