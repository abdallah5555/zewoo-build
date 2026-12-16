-- بحث الخريطة محليًا: أسماء الأماكن والشوارع في منطقة الإطلاق بتتخزن عندنا،
-- والبحث بيحصل في الداتابيز بدل ما يتبعت لنوميناتيم.
--
-- ليه: سياسة OSMF بتمنع إرسال بيانات شخصية، وحد الطلبات (طلب/ثانية) مجموع على
-- كل مستخدمي التطبيق — وحاجة زي كده مستحيل تتحقق من الكلاينت. وأي عنوان خاص
-- (عنوان محل، عنوان بيت) كان بيتبعت لسيرفر عام مع كل بحث.
--
-- البيانات نفسها مش في الميجريشن: بتتحمّل مرة واحدة بـ`scripts/import-map-places.mjs`
-- من `supabase/data/map_places.csv` (مستخرج من OSM مرة واحدة، تنزيل مش وقت
-- التشغيل). الميجريشن ده بيعمل الجدول والدالة والفهرسين بس.

create table if not exists public.map_places (
  id bigserial primary key,
  name text not null,
  name_en text,
  kind text,
  lat double precision not null,
  lon double precision not null,
  -- مفتاح البحث: الاسم بعد توحيد الحروف. بيتحسب وقت التحميل بنفس دالة البحث،
  -- فـ«شارع الجيش» و«شارع الجيّش» و«شارع الجيش» بألف مقصورة بيلاقوا نفس الحاجة.
  search_key text not null
);

comment on table public.map_places is
  'أسماء شوارع وأماكن منطقة الإطلاق، مستخرجة من OSM مرة واحدة. البحث عنها محلي — مفيش أي طلب خارجي وقت الاستخدام.';

create index if not exists map_places_search_key_idx on public.map_places (search_key text_pattern_ops);
create index if not exists map_places_ll_idx on public.map_places (lat, lon);

-- توحيد النص العربي: تشكيل وتطويل وهمزات وألف مقصورة وتاء مربوطة. immutable
-- عشان ينفع يتحسب وقت التحميل وتتحسب بيه الاستعلامات بنفس الشكل.
create or replace function public.map_norm(p text)
returns text
language sql
immutable
as $$
  select btrim(
    regexp_replace(
      translate(
        lower(coalesce(p, '')),
        'أإآٱىةًٌٍَُِّْـ',
        'اااايه'
      ),
      '\s+', ' ', 'g'
    )
  );
$$;

comment on function public.map_norm(text) is
  'توحيد نص عربي للبحث: همزات وألف مقصورة وتاء مربوطة وتشكيل وتطويل ومسافات.';

-- البحث: أقرب النتايج للمكان اللي الخريطة واقفة عليه، والاسم بيبدأ بالكلمة
-- الأول قبل اللي جواها. مفيش أي شبكة هنا.
create or replace function public.search_map_places(
  p_q text,
  p_lat double precision default null,
  p_lon double precision default null,
  p_limit int default 8
)
returns table (name text, name_en text, kind text, lat double precision, lon double precision, distance_m double precision)
language sql
stable
security definer
set search_path = public
as $$
  with q as (select public.map_norm(p_q) as key)
  select
    p.name,
    p.name_en,
    p.kind,
    p.lat,
    p.lon,
    case
      when p_lat is null or p_lon is null then null
      else 6371000 * acos(
        greatest(-1, least(1,
          sin(radians(p_lat)) * sin(radians(p.lat))
          + cos(radians(p_lat)) * cos(radians(p.lat)) * cos(radians(p.lon - p_lon))
        ))
      )
    end as distance_m
  from public.map_places p, q
  where length(q.key) >= 2
    and p.search_key like '%' || q.key || '%'
  order by
    (p.search_key like q.key || '%') desc,
    distance_m nulls last,
    length(p.name)
  limit greatest(1, least(coalesce(p_limit, 8), 20));
$$;

comment on function public.search_map_places(text, double precision, double precision, int) is
  'بحث محلي في أسماء الأماكن المخزّنة. بيرجّع [] لو مفيش نتايج، ومش بيرمي لو الخريطة مش محددة.';

revoke all on function public.search_map_places(text, double precision, double precision, int) from public;
grant execute on function public.search_map_places(text, double precision, double precision, int) to authenticated;

alter table public.map_places enable row level security;

-- القراءة المباشرة مقفولة: البحث بيعدي من الدالة بس، عشان محدش يسحب الجدول كله.
drop policy if exists map_places_none on public.map_places;
create policy map_places_none on public.map_places for select to authenticated using (false);

revoke all on public.map_places from anon, authenticated;
