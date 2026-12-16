-- إعدادات الخريطة في صف واحد على السيرفر، مش في الكود.
--
-- ليه: شروط OSMF بتقول لازم نقدر نغيّر الخدمة (أو نقفلها) من غير تحديث
-- للتطبيق. قبل كده الـtiles كانت مكتوبة `tile.openstreetmap.de` جوه الكود،
-- والبحث كان رايح لنوميناتيم من الكلاينت — يعني أي تغيير كان محتاج نسخة جديدة
-- على أجهزة الناس.
--
-- اللي في الصف: قالب الـtiles، اسم دالة البحث، الإسناد، وأقصى تكبير. الكلاينت
-- بيقراه مرة وبيخزّنه، ولو ما قدرش يقراه بيفضل شغّال من غير كروت (شبكة + دبوس).

create table if not exists public.map_config (
  id boolean primary key default true check (id),
  -- {z}/{x}/{y} بتتبدل. سيرفر OSMF بيسمح بالعرض التفاعلي العادي للإنسان بس،
  -- وممنوع التحميل المسبق أو التنزيل للاستخدام أوفلاين.
  tile_url text not null default 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  max_zoom int not null default 19,
  attribution text not null default '© OpenStreetMap contributors',
  attribution_url text not null default 'https://www.openstreetmap.org/copyright',
  -- اسم دالة البحث المحلية. البحث بيحصل في الداتابيز، مش على سيرفر بره.
  geocode_rpc text not null default 'search_map_places',
  updated_at timestamptz not null default now()
);

comment on table public.map_config is
  'إعدادات الخريطة: قالب الكروت ودالة البحث والإسناد. صف واحد، بيتقرا من التطبيق وقت التشغيل.';

insert into public.map_config (id) values (true) on conflict (id) do nothing;

create or replace function public.map_config()
returns table (tile_url text, max_zoom int, attribution text, attribution_url text, geocode_rpc text)
language sql
stable
security definer
set search_path = public
as $$
  select c.tile_url, c.max_zoom, c.attribution, c.attribution_url, c.geocode_rpc
  from public.map_config c
  where c.id;
$$;

revoke all on function public.map_config() from public;
grant execute on function public.map_config() to authenticated;

alter table public.map_config enable row level security;

-- القراءة من الدالة بس، والكتابة للأوبس من لوحة التحكم.
drop policy if exists map_config_read on public.map_config;
create policy map_config_read on public.map_config for select to authenticated using (false);

revoke all on public.map_config from anon, authenticated;
