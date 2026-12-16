-- 0124: بلاغات التطبيق — مشكلة بتوصل فوراً، اقتراح بيستنى الملخّص.
--
-- الجدول اللي التطبيق بيكتب فيه: مشكلة أو اقتراح، ومعاها الشاشة والنسخة
-- والجهاز. القراءة للأوبس بس. المشكلة بتروح تليجرام بسرعة لو جديدة أو لو
-- تكررت لحد حد معيّن، ومش أكتر من مرة في الساعة لنفس المشكلة. الاقتراح
-- عمره ما يبعت لوحده: بيتجمّع ويتبعت في رسالة واحدة يومية.

begin;

create table if not exists public.app_errors (
    id bigserial primary key,
    created_at timestamptz not null default now(),
    profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
    role text,
    app_version text,
    runtime_version text,
    screen text,
    message text not null,
    stack text,
    device_model text,
    os text,
    online boolean,
    note text,
    actions jsonb,
    source text not null default 'auto' check (source in ('auto', 'user')),
    type text not null default 'problem' check (type in ('problem', 'suggestion')),
    fingerprint text,
    digested_at timestamptz
);

create index if not exists app_errors_fingerprint on public.app_errors (fingerprint, created_at desc);
create index if not exists app_errors_recent on public.app_errors (created_at desc);

alter table public.app_errors enable row level security;

drop policy if exists app_errors_insert_own on public.app_errors;
create policy app_errors_insert_own on public.app_errors
    for insert to authenticated
    with check (profile_id = auth.uid());

drop policy if exists app_errors_read_ops on public.app_errors;
create policy app_errors_read_ops on public.app_errors
    for select to authenticated
    using (public.my_role() = 'ops');

-- مفيش سياسة تعديل أو حذف: البلاغ بيتكتب مرة وما بيتغيرش.
revoke all on public.app_errors from public, anon, authenticated;
grant select, insert on public.app_errors to authenticated;
grant usage, select on sequence public.app_errors_id_seq to authenticated;

-- المشكلة بتوصل تليجرام: أول مرة، أو لما تعدّي الحد، وبس مرة في الساعة
-- لنفس البصمة. الاقتراح ما بيتبعتش هنا خالص.
create or replace function public._app_error_route()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_seen    integer;
    v_last    timestamptz;
    v_limit   integer := 5;
    v_repeat  interval := interval '60 minutes';
begin
    if new.fingerprint is null or btrim(new.fingerprint) = '' then
        new.fingerprint := md5(coalesce(new.screen, '') || '|' || coalesce(new.message, ''));
    end if;

    if new.type <> 'problem' then
        return new;
    end if;

    select count(*), max(created_at)
      into v_seen, v_last
      from public.app_errors
     where fingerprint = new.fingerprint
       and type = 'problem'
       and created_at > now() - interval '24 hours';

    if v_seen = 0 or v_seen + 1 = v_limit then
        if v_last is null or v_last < now() - v_repeat then
            perform public._ops_tg_enqueue(format(
                '<b>مشكلة في التطبيق</b>%s%s%s%s%s%s%s',
                E'\n' || coalesce(new.screen, '—'),
                E'\n' || left(coalesce(new.message, ''), 300),
                E'\n' || 'مرات: ' || (v_seen + 1),
                case when new.app_version is not null then E'\n' || 'نسخة: ' || new.app_version else '' end,
                case when new.device_model is not null then E'\n' || new.device_model || coalesce(' · ' || new.os, '') else '' end,
                case when new.role is not null then E'\n' || 'دور: ' || new.role else '' end,
                case when coalesce(new.online, true) = false then E'\n' || 'من غير نت' else '' end));
        end if;
    end if;

    return new;
end $$;

drop trigger if exists app_errors_route on public.app_errors;
create trigger app_errors_route
    before insert on public.app_errors
    for each row execute function public._app_error_route();

-- الاقتراحات: رسالة واحدة في اليوم.
create or replace function public.send_app_suggestions_digest()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_count integer;
    v_body  text;
begin
    select count(*) into v_count
      from public.app_errors
     where type = 'suggestion' and digested_at is null;
    if v_count = 0 then return; end if;

    select string_agg(line, E'\n') into v_body from (
        select format('• %s: %s', coalesce(screen, '—'), left(coalesce(note, message), 160)) as line
          from public.app_errors
         where type = 'suggestion' and digested_at is null
         order by created_at desc
         limit 12
    ) x;

    perform public._ops_tg_enqueue(format('<b>اقتراحات النهاردة (%s)</b>%s%s', v_count, E'\n', v_body));

    update public.app_errors set digested_at = now()
     where type = 'suggestion' and digested_at is null;
end $$;

revoke all on function public.send_app_suggestions_digest() from public, anon, authenticated;

do $$
begin
    if exists (select 1 from cron.job where jobname = 'app-suggestions-digest') then
        perform cron.unschedule('app-suggestions-digest');
    end if;
    perform cron.schedule('app-suggestions-digest', '0 19 * * *', 'select public.send_app_suggestions_digest()');
exception when others then
    raise notice 'cron not available: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
