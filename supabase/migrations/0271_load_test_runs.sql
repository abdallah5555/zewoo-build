-- 0271: سجل اختبار الحمل — كل جلسة بتكتب صف واحد، والصف بيفضل حتى لو الجلسة فشلت.
-- ليه: من غير صف لكل جلسة، الفجوات في البيانات مش هتفرق بين «مفيش حمل» و«الحمل وقع».
-- الكتابة من الـworkflow عبر دالة security definer، والقراءة للأوبس بس.

create table if not exists public.load_test_runs (
  id bigserial primary key,
  ran_at timestamptz not null default now(),
  mode text not null,
  requests integer not null default 0,
  ok integer not null default 0,
  failed integer not null default 0,
  min_ms integer,
  avg_ms integer,
  p95_ms integer,
  max_ms integer,
  error_kinds jsonb not null default '{}'::jsonb,
  db_size_mb integer,
  orders_total integer,
  aborted boolean not null default false,
  note text
);

create index if not exists load_test_runs_ran_at_idx on public.load_test_runs (ran_at desc);

alter table public.load_test_runs enable row level security;

drop policy if exists load_test_runs_ops_read on public.load_test_runs;
create policy load_test_runs_ops_read on public.load_test_runs
  for select using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'ops'));

create or replace function public.record_load_test_run(p jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  insert into public.load_test_runs
    (mode, requests, ok, failed, min_ms, avg_ms, p95_ms, max_ms, error_kinds, db_size_mb, orders_total, aborted, note)
  values (
    coalesce(p->>'mode', 'unknown'),
    coalesce((p->>'requests')::int, 0),
    coalesce((p->>'ok')::int, 0),
    coalesce((p->>'failed')::int, 0),
    nullif(p->>'min_ms','')::int,
    nullif(p->>'avg_ms','')::int,
    nullif(p->>'p95_ms','')::int,
    nullif(p->>'max_ms','')::int,
    coalesce(p->'error_kinds', '{}'::jsonb),
    nullif(p->>'db_size_mb','')::int,
    nullif(p->>'orders_total','')::int,
    coalesce((p->>'aborted')::boolean, false),
    p->>'note'
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.record_load_test_run(jsonb) from public;
grant execute on function public.record_load_test_run(jsonb) to anon, authenticated;

-- مقاييس للجلسة: الحجم وعدد الأوردرات، عشان الحمل يوقف نفسه قبل ما المشروع يتقفل.
create or replace function public.load_test_metrics()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'db_size_mb', (pg_database_size(current_database()) / 1024 / 1024)::int,
    'orders_total', (select count(*) from public.orders),
    'open_load_orders', (select count(*) from public.orders o
                          join public.order_shops os on os.order_id = o.id
                          join public.shops s on s.id = os.shop_id
                         where s.name like 'محل حمل اختبار%' and o.status not in ('delivered','cancelled','failed'))
  );
$$;
revoke all on function public.load_test_metrics() from public;
grant execute on function public.load_test_metrics() to anon, authenticated;
