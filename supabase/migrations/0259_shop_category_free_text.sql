-- فئة المحل بقت نص حر بدل قايمة مقفولة.
--
-- الطلب: «أي مجال مش شرط أكل». القيد shops_category_shape كان بيمنع أي فئة برّه
-- العشرة (bakery, butcher, drinks, grocery, home_food, other, pharmacy,
-- restaurant, sweets, vegetables). العشرة بيفضلوا شيبس في الشاشة، لكن السيرفر
-- بقى يقبل أي اسم مجال لحد ٤٠ حرف.
--
-- seller_kind (restaurant / home_kitchen) عمود تاني ومالوش علاقة: هو اللي
-- بيتحكم في منطق المطبخ، والقيد ده كان على category بس.

alter table public.shops drop constraint if exists shops_category_shape;

alter table public.shops
  add constraint shops_category_shape check (
    category is null or (length(btrim(category)) between 1 and 40)
  );

comment on column public.shops.category is
  'اسم المجال كما يكتبه صاحب المحل. العشرة المعروفة شيبس في الشاشة، وأي نص لحد ٤٠ حرف مقبول.';
