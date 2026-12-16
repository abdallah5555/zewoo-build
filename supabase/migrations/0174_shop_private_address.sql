-- 0174: الخطوة الأولى لقفل عنوان مطبخ البيت. جدول خاص + اسم منطقة قصير.
--
-- المشكلة، مقاسة على القاعدة الحيّة بحساب عميل عادي:
--   GET /rest/v1/shops?id=eq.<مطبخ>&select=name,address_text,lat,lng,phone
--   رجّع 200 ومعاه عنوان البيت والنقطة، لأن سياسة shops_read بتسمح لأي حساب
--   مسجل يقرا أي محل مقبول.
--
-- الملف ده بيعمل حاجتين بس، ومش بيغيّر سلوك أي شاشة:
--   1. جدول shop_private للعنوان والنقطة والتليفون الحقيقيين، مقروء للمشرفين
--      ولمين بيشتغل في المحل ده بس.
--   2. zones.display_name: اسم قصير للمنطقة بيتطبع في سطر العنوان بدل الاسم
--      الكامل اللي بيقرا زي غلطة على الشاشة.
--
-- اللي الملف ده مش بيعمله، وعن قصد: مش بينقل ولا بيمسح عنوان أي محل من صف
-- المحل. النقل ده بيحصل في 0175، ولازم يتأخر لما الدوال اللي بتقرا
-- shops.address_text تتعدّل، وإلا المندوب هياخد اسم المنطقة بدل عنوان الاستلام.
--
-- الدوال اللي بتقرا shops.address_text النهاردة (مقروءة من pg_proc على القاعدة
-- الحيّة، مش من الذاكرة): courier_basket و courier_basket_old و ops_order_detail
-- و ops_review_queue و ops_shops و wa_cart و wa_confirm و wa_session.
-- يعني مسح العنوان من صف المحل قبل تعديلهم بيكسر عنوان الاستلام عند المندوب
-- وكروت المراجعة عند الإدارة. الترتيب جزء من الشغل، مش تفصيلة.

-- المشغّل بيلفّ الاستعلام في transaction بنفسه؛ begin/commit صريحين بيترفضوا
-- على الـendpoint (42601). فالملف بيتنفّذ زي ما هو من غير wrapper.

create table if not exists public.shop_private (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  address_text text,
  lat double precision,
  lng double precision,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.shop_private enable row level security;

-- القراءة: المشرفين، أو واحد بيشتغل في المحل ده. مفيش عميل هنا.
drop policy if exists shop_private_read on public.shop_private;
create policy shop_private_read on public.shop_private
  for select using (
    is_ops()
    or exists (
      select 1 from public.shop_members m
      where m.shop_id = shop_private.shop_id and m.profile_id = auth.uid()
    )
  );

-- الكتابة: المشرفين، أو حامل صلاحية بيانات المحل.
drop policy if exists shop_private_write on public.shop_private;
create policy shop_private_write on public.shop_private
  for all using (is_ops() or shop_has_perm(shop_id, 'shop_details'))
  with check (is_ops() or shop_has_perm(shop_id, 'shop_details'));

revoke all on public.shop_private from anon, authenticated;
grant select, insert, update on public.shop_private to authenticated;

-- اسم قصير للمنطقة، مأخوذ من اسم المنطقة نفسها مش مخترع.
alter table public.zones add column if not exists display_name text;
update public.zones
set display_name = 'المرج الجديدة'
where display_name is null and name = 'من المرج الجديدة للخانكة';

-- نقل العنوان الحقيقي لكل محل مرة واحدة، من غير ما يتكتب على الموجود.
insert into public.shop_private (shop_id, address_text, lat, lng, phone)
select id, address_text, lat, lng, phone from public.shops
on conflict (shop_id) do nothing;


-- القراءة بعد التطبيق:
--   select count(*) as private_rows from public.shop_private;
--   select s.name, s.seller_kind, s.address_text, p.address_text as private_address
--   from public.shops s left join public.shop_private p on p.shop_id = s.id
--   order by s.created_at;
--   select name, display_name from public.zones;
--
-- المتوقع: عدد صفوف shop_private = عدد صفوف shops، وعنوان كل محل زي ما هو في
-- الصفين، وصف المحل نفسه ما اتغيرش (التسريب لسه شغال، وده مقصود في الملف ده).
