-- توكنات Expo القديمة مش صالحة لجوجل خلاص: السيرفر بقى يبعت بـFCM مباشرة.
-- كانت بتتجرّب مع كل إشعار، وبترجّع NOT_A_GOOGLE_TOKEN، وبتكتب صف فشل كل مرة —
-- يعني سجل مليان فشل مش عطل، وعدّاد «فشل» بيكدب.
-- الحل: الصفوف ما تتشالش (التاريخ يفضل مقروء)، بس بتتنقل لجدول تقاعد والسيرفر
-- ما بيشوفهاش خلاص.
create table if not exists public.push_tokens_retired (
  id uuid primary key,
  profile_id uuid,
  token text not null,
  platform text,
  updated_at timestamptz,
  retired_at timestamptz not null default now(),
  reason text not null
);

comment on table public.push_tokens_retired is
  'توكنات مسحوبة من جدول الإرسال. بتتحفظ عشان التاريخ، ومفيش إرسال ليها.';

alter table public.push_tokens_retired enable row level security;

-- الأوبس بس هي اللي تقرا. مفيش كتابة من العميل: الدالة دي بس بتكتب.
drop policy if exists push_tokens_retired_read_ops on public.push_tokens_retired;
create policy push_tokens_retired_read_ops on public.push_tokens_retired
  for select to authenticated using (public.my_role() = 'ops');

-- تقاعد أي توكن Expo موجود، مرة واحدة. بيتكرر بأمان.
with moved as (
  delete from public.push_tokens
   where token like 'ExponentPushToken%'
  returning id, profile_id, token, platform, updated_at
)
insert into public.push_tokens_retired (id, profile_id, token, platform, updated_at, reason)
select id, profile_id, token, platform, updated_at, 'expo_token_cannot_reach_fcm'
  from moved
on conflict (id) do nothing;

-- ودالة صغيرة للتقاعد من هنا ورايح لو ظهر واحد تاني (تطبيق قديم سجّل توكن).
create or replace function public.retire_expo_tokens()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare v_n integer;
begin
  with moved as (
    delete from public.push_tokens
     where token like 'ExponentPushToken%'
    returning id, profile_id, token, platform, updated_at
  )
  insert into public.push_tokens_retired (id, profile_id, token, platform, updated_at, reason)
  select id, profile_id, token, platform, updated_at, 'expo_token_cannot_reach_fcm'
    from moved
  on conflict (id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $fn$;
