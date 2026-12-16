-- 0274 — نتيجة نشر الـOTA تتكتب في الداتابيز، مش في لوج GitHub.
--
-- المشكلة: كل تعديل بعد أول APK بيمشي OTA، والريبو الخاص مش مقروء من غير
-- توكن، فمفيش طريقة نعرف إن النشر نجح ولا فشل من غير ما حد يفتح Actions.
-- آخر خطوة في ota-publish بتكتب صف هنا: الـentry id اللي التطبيق هيستلمه،
-- الـruntime، الـcommit، والنتيجة والسبب.
create table if not exists public.ota_publishes (
  id            bigserial primary key,
  published_at  timestamptz not null default now(),
  commit_sha    text,
  runtime       text,
  channel       text,
  entry_id      text,
  ok            boolean not null default false,
  note          text
);

create index if not exists ota_publishes_recent on public.ota_publishes (published_at desc);

alter table public.ota_publishes enable row level security;

drop policy if exists ota_publishes_read on public.ota_publishes;
create policy ota_publishes_read on public.ota_publishes
  for select to authenticated using (public.is_ops());

create or replace function public.record_ota_publish(p jsonb)
returns bigint
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_id bigint;
begin
  insert into public.ota_publishes (commit_sha, runtime, channel, entry_id, ok, note)
  values (nullif(p->>'commit_sha',''), nullif(p->>'runtime',''), nullif(p->>'channel',''),
          nullif(p->>'entry_id',''), coalesce((p->>'ok')::boolean, false),
          nullif(p->>'note',''))
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.record_ota_publish(jsonb) from public;
grant execute on function public.record_ota_publish(jsonb) to anon, authenticated;
