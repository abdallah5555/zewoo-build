-- 0060 قائمة انتظار التطبيق: أي حد على الموقع يسيب رقمه، ورقم واحد لكل شخص

create table if not exists public.app_waitlist (
    id         uuid primary key default gen_random_uuid(),
    phone      text not null,
    source     text not null default 'site',
    created_at timestamptz not null default now()
);

create unique index if not exists app_waitlist_phone_idx on public.app_waitlist (phone);
create index if not exists app_waitlist_created_idx on public.app_waitlist (created_at desc);

alter table public.app_waitlist enable row level security;

-- مفيش سياسة كتابة أو قراءة: الدخول كله من الدوال تحت، عشان الأرقام متبقاش مقروءة لأي حد.

create or replace function public.join_waitlist(p_phone text, p_source text default 'site')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_added boolean := false;
    v_source text := nullif(btrim(coalesce(p_source, '')), '');
begin
    if v_phone is null then
        raise exception 'BAD_PHONE';
    end if;

    insert into public.app_waitlist (phone, source)
    values (v_phone, coalesce(v_source, 'site'))
    on conflict (phone) do nothing;

    v_added := found;

    return jsonb_build_object('ok', true, 'already', not v_added, 'phone', v_phone);
end $$;

create or replace function public.ops_waitlist()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_rows  jsonb;
    v_count integer;
begin
    if not public.is_ops() then raise exception 'NOT_OPS'; end if;

    select count(*)::int into v_count from public.app_waitlist;

    select coalesce(jsonb_agg(row_to_json(x) order by x.created_at desc), '[]'::jsonb)
      into v_rows
      from (
        select phone, source, created_at from public.app_waitlist order by created_at desc limit 1000
      ) x;

    return jsonb_build_object('count', v_count, 'rows', v_rows);
end $$;

revoke all on function public.join_waitlist(text, text) from public;
revoke all on function public.ops_waitlist() from public;

grant execute on function public.join_waitlist(text, text) to anon;
grant execute on function public.join_waitlist(text, text) to authenticated;
grant execute on function public.ops_waitlist() to authenticated;

notify pgrst, 'reload schema';
