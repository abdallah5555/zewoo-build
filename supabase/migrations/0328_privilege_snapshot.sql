-- 0328 — بصمة الصلاحيات اليومية: صورة كاملة لصلاحيات anon/authenticated،
-- والفرق مع اليوم اللي قبله يتكتب ويتقال.
--
-- ليه: أي `grant` بيتكتب بالغلط (زي `grant select on wallet_entries to anon`)
-- بيفتح بيانات على الإنترنت من غير ما حد ياخد باله، ومفيش حاجة في التطبيق
-- بتلاحظه. الصورة اليومية بتخلي التغيير **ظاهر** في صف واحد قابل للمقارنة.
--
-- مفيش أي تعديل على الصلاحيات نفسها — الدالة بتقرا وتكتب صف واحد في جدولها.

create table if not exists public.privilege_snapshots (
    id uuid primary key default gen_random_uuid(),
    taken_on date not null unique,
    payload jsonb not null,
    diff jsonb,
    alerted boolean not null default false,
    created_at timestamptz not null default now()
);

alter table public.privilege_snapshots enable row level security;

revoke all on public.privilege_snapshots from anon;
revoke all on public.privilege_snapshots from authenticated;

create or replace function public._privilege_payload()
returns jsonb
language sql
stable
security definer
set search_path to public, pg_temp
as $$
    select jsonb_build_object(
        'tables', coalesce((
            select jsonb_object_agg(k, v)
              from (
                select g.table_name || ':' || g.grantee as k,
                       jsonb_agg(g.privilege_type order by g.privilege_type) as v
                  from information_schema.role_table_grants g
                 where g.table_schema = 'public'
                   and g.grantee in ('anon', 'authenticated')
                 group by 1
              ) t), '{}'::jsonb),
        'functions', coalesce((
            select jsonb_object_agg(k, v)
              from (
                select p.oid::regprocedure::text || ':' || r as k, jsonb_build_array('EXECUTE') as v
                  from pg_proc p
                  join pg_namespace n on n.oid = p.pronamespace
                  cross join (values ('anon'), ('authenticated')) as roles(r)
                 where n.nspname = 'public'
                   and has_function_privilege(roles.r, p.oid, 'EXECUTE')
              ) f), '{}'::jsonb),
        'rls', coalesce((
            select jsonb_object_agg(c.relname, c.relrowsecurity)
              from pg_class c
              join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind = 'r'), '{}'::jsonb));
$$;

revoke all on function public._privilege_payload() from public;
revoke all on function public._privilege_payload() from anon;
revoke all on function public._privilege_payload() from authenticated;

create or replace function public._privilege_snapshot()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
    v_now jsonb := public._privilege_payload();
    v_prev jsonb;
    v_diff jsonb := '{}'::jsonb;
    k text;
begin
    select payload into v_prev
      from public.privilege_snapshots
     where taken_on < current_date
     order by taken_on desc
     limit 1;

    if v_prev is not null then
        for k in select jsonb_object_keys(v_now) loop
            if (v_now -> k) is distinct from (v_prev -> k) then
                v_diff := v_diff || jsonb_build_object(k, jsonb_build_object('before', v_prev -> k, 'after', v_now -> k));
            end if;
        end loop;
    end if;

    insert into public.privilege_snapshots (taken_on, payload, diff)
    values (current_date, v_now, nullif(v_diff, '{}'::jsonb))
    on conflict (taken_on) do update
        set payload = excluded.payload,
            diff = excluded.diff
      where public.privilege_snapshots.payload is distinct from excluded.payload;

    -- الفرق بيتقال مرة واحدة في اليوم، ومفيش صف في `app_errors`.
    -- `alerted` بيتقرا الأول: تشغيل الدالة مرتين في نفس اليوم ما يبعتش التنبيه مرتين.
    if v_diff <> '{}'::jsonb then
        update public.privilege_snapshots
           set diff = v_diff
         where taken_on = current_date;
        if not exists (select 1 from public.privilege_snapshots where taken_on = current_date and alerted) then
            perform public._notify_ops(
                'صلاحيات اتغيرت النهاردة',
                left(v_diff::text, 180),
                null);
            update public.privilege_snapshots set alerted = true where taken_on = current_date;
        end if;
    end if;

    return jsonb_build_object('taken_on', current_date, 'changed', v_diff <> '{}'::jsonb);
end;
$$;

revoke all on function public._privilege_snapshot() from public;
revoke all on function public._privilege_snapshot() from anon;
revoke all on function public._privilege_snapshot() from authenticated;

select cron.schedule('privilege-snapshot', '15 3 * * *', 'select public._privilege_snapshot()');
