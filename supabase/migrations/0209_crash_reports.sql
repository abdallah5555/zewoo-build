-- 0209: مكان للتقرير عن كراش قبل تسجيل الدخول.
--
-- ليه: app_errors بيقبل الكتابة من authenticated بس، وعمود profile_id فيه
-- NOT NULL default auth.uid(). يعني تطبيق بيموت قبل ما حد يسجّل دخول مش
-- بيقدر يقول ولا كلمة، وده بالظبط الكراش اللي ضيّع الليلة كلها.
--
-- الجدول ده منفصل عن app_errors عن قصد: app_errors ملاحظات ومشاكل من مستخدم
-- داخل، والده تقارير كراش مش محتاجة جلسة. مفيش فيه أي بيانات شخصية: مفيش
-- تليفون ولا إيميل ولا توكن، وبس اللي الحارس بيبعته.
create table if not exists public.crash_reports (
    id              bigserial primary key,
    created_at      timestamptz not null default now(),
    -- معرّف عشوائي بيتولد على الجهاز، بيستخدم للحد من التكرار بس.
    install_id      text,
    -- بيتملى لو كان فيه جلسة وقت الكراش، ويفضل فاضي لو مفيش.
    profile_id      uuid,
    app_version     text,
    runtime_version text,
    screen          text,
    message         text not null,
    stack           text,
    os              text,
    device_model    text,
    online          boolean,
    fatal           boolean not null default false,
    fingerprint     text
);

alter table public.crash_reports enable row level security;
-- مفيش أي عميل بيقرا الجدول ده مباشرة. القراءة للأوبس من الشاشة، والكتابة
-- من الدالة اللي تحت بس.
revoke all on public.crash_reports from anon;
revoke all on public.crash_reports from authenticated;
revoke all on public.crash_reports from public;

create index if not exists crash_reports_created_idx on public.crash_reports (created_at desc);
create index if not exists crash_reports_install_idx on public.crash_reports (install_id, created_at desc);
create index if not exists crash_reports_fingerprint_idx on public.crash_reports (fingerprint, created_at desc);

-- المسار الوحيد للكتابة: دالة بتقبل مفتاح عام، بترفض أي حاجة كبيرة أو فاضية،
-- وبتحط سقف على عدد التقارير عشان الجدول ما يتحولش لباب سبام.
create or replace function public.crash_report(p jsonb)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_install  text := nullif(btrim(coalesce(p ->> 'install_id', '')), '');
    v_message  text := left(btrim(coalesce(p ->> 'message', '')), 500);
    v_count    integer;
    v_recent   integer;
    v_device   text := left(coalesce(p ->> 'device_model', ''), 80);
begin
    if v_message = '' then return false; end if;

    -- السقف: ٢٠ تقرير في الساعة لنفس التثبيت، و٣٠٠ في الساعة للكل.
    if v_install is not null then
        select count(*) into v_count
          from public.crash_reports
         where install_id = v_install and created_at > now() - interval '1 hour';
        if v_count >= 20 then return false; end if;
    end if;
    select count(*) into v_count
      from public.crash_reports
     where created_at > now() - interval '1 hour';
    if v_count >= 300 then return false; end if;

    insert into public.crash_reports (
        install_id, profile_id, app_version, runtime_version, screen,
        message, stack, os, device_model, online, fatal, fingerprint)
    values (
        v_install,
        auth.uid(),
        left(coalesce(p ->> 'app_version', ''), 40),
        left(coalesce(p ->> 'runtime_version', ''), 40),
        left(coalesce(p ->> 'screen', ''), 200),
        v_message,
        left(coalesce(p ->> 'stack', ''), 4000),
        left(coalesce(p ->> 'os', ''), 60),
        v_device,
        case when p ? 'online' then (p ->> 'online')::boolean else null end,
        coalesce((p ->> 'fatal')::boolean, false),
        left(coalesce(p ->> 'fingerprint', ''), 200));

    -- تنبيه في تليجرام أول مرة بس في نص ساعة، عشان الكراش المتكرر ما يغرقش الشات.
    select count(*) into v_recent
      from public.crash_reports
     where coalesce(fingerprint, '') = coalesce(left(coalesce(p ->> 'fingerprint', ''), 200), '')
       and created_at > now() - interval '30 minutes';
    if v_recent <= 1 then
        perform public._ops_tg_enqueue(
            '<b>التطبيق وقع</b>'
            || E'\n' || left(coalesce(p ->> 'screen', '—'), 120)
            || E'\n' || left(v_message, 300)
            || case when v_device <> '' then E'\n' || v_device else '' end
            || E'\n' || 'نسخة: ' || coalesce(nullif(p ->> 'app_version', ''), '—')
            || case when auth.uid() is null then E'\n' || 'قبل تسجيل الدخول' else '' end);
    end if;

    return true;
end $function$;

revoke all on function public.crash_report(jsonb) from public;
grant execute on function public.crash_report(jsonb) to anon, authenticated;
