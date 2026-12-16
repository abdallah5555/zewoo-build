-- تنبيهات الأخطاء بقت تقول: أنهي سطح، إيه اللي وقع، وفين — بالترتيب اللي صاحب
-- المشروع طلبه بعد ما قرا رسايل الليلة وما عرفش يفرّق بين التطبيق والويب:
--   «التطبيق وقع — ويب — نسخة 0.4.13 — شاشة المندوب»
-- الشكل القديم كان بيسيب السطح غايب خالص، فخطأ جاي من حزمة الويب في متصفح
-- كان بيتقرا كأن التطبيق وقع على تليفون.

create or replace function public._surface_label(p_os text)
returns text
language sql
immutable
as $fn$
  select case
    when p_os is null or btrim(p_os) = '' then 'مش معروف'
    when p_os ilike 'android%' then 'تطبيق أندرويد'
    when p_os ilike 'ios%' or p_os ilike '%iphone%' or p_os ilike '%ipad%' then 'آيفون PWA'
    when p_os ilike 'web%' then 'ويب'
    else left(p_os, 40)
  end;
$fn$;

comment on function public._surface_label(text) is
  'اسم السطح اللي الخطأ جه منه: تطبيق أندرويد / آيفون PWA / ويب. من عمود os.';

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
    v_screen   text := nullif(left(coalesce(p ->> 'screen', ''), 200), '');
    v_version  text := coalesce(nullif(left(coalesce(p ->> 'app_version', ''), 40), ''), '—');
    v_surface  text := public._surface_label(p ->> 'os');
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
            || E'\n' || v_surface || ' · نسخة ' || v_version
            || case when v_screen is not null then ' · ' || public._screen_label(v_screen) else '' end
            || E'\n' || 'المسار: ' || coalesce(v_screen, '—')
            || E'\n' || left(v_message, 300)
            || case when v_device <> '' then E'\n' || 'جهاز: ' || v_device else '' end
            || case when auth.uid() is null then E'\n' || 'قبل تسجيل الدخول' else '' end);
    end if;

    return true;
end $function$;

-- ٢) «مشكلة في التطبيق»: نفس الترتيب — السطح والنسخة والشاشة الأول، والتفصيل
-- التقني تحتهم. الرسالة الأصلية بقت في سطر «الرسالة:» بدل ما تبقى هي العنوان.
create or replace function public._app_error_route()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_seen    integer;
    v_last    timestamptz;
    v_limit   integer := 5;
    v_repeat  interval := interval '60 minutes';
    v_screen  text := nullif(btrim(coalesce(new.screen, '')), '');
    v_version text := coalesce(nullif(btrim(coalesce(new.app_version, '')), ''), '—');
    v_surface text := public._surface_label(new.os);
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
                E'\n' || v_surface || ' · نسخة ' || v_version || case when v_screen is not null then ' · ' || public._screen_label(v_screen) else '' end,
                E'\n' || 'المسار: ' || coalesce(v_screen, '—'),
                E'\n' || 'الرسالة: ' || left(coalesce(new.message, ''), 300),
                E'\n' || 'مرات: ' || (v_seen + 1),
                case when new.device_model is not null and btrim(new.device_model) <> '' then E'\n' || 'جهاز: ' || new.device_model else '' end,
                case when new.role is not null then E'\n' || 'دور: ' || new.role else '' end,
                case when coalesce(new.online, true) = false then E'\n' || 'من غير نت' else '' end));
        end if;
    end if;

    return new;
end $function$;

-- أسماء الشاشات في القاعدة مسارات تقنية ((courier)/courier، sign-in). التنبيه
-- بيقول الشاشة بالعربي اللي الناس بتعرفها، والمسار التقني في سطر «المسار» تحتها.
create or replace function public._screen_label(p_screen text)
returns text
language sql
immutable
as $fn$
  select case btrim(coalesce(p_screen, ''))
    when '' then null
    when 'sign-in' then 'تسجيل الدخول'
    when 'ops' then 'لوحة التشغيل'
    when 'shop' then 'شاشة المحل'
    when 'courier' then 'شاشة المندوب'
    when '(courier)/courier' then 'شاشة المندوب'
    when '(courier)/feed' then 'طلبات المندوب'
    when '(customer)/basket' then 'سلة العميل'
    when '(customer)/orders' then 'طلبات العميل'
    when '(customer)/index' then 'الشاشة الرئيسية'
    when '(shop)/board' then 'لوحة المحل'
    else left(p_screen, 60)
  end;
$fn$;

comment on function public._screen_label(text) is
  'اسم الشاشة بالعربي للتنبيه؛ المسار التقني بيتكتب في سطر لوحده تحته.';
