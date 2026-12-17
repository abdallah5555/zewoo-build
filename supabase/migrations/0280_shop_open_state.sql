-- 0280: حاسبة واحدة لحالة المحل. كل شاشة بتسأل نفس الدالة.
-- العيب: صفحة المحل كانت بتقرا `shops.is_open` لوحده، شاشة المواعيد كانت بتقرا
-- المواعيد بس (من غير `is_open`)، والعميل كان بيدمج الاتنين في الشاشة. فصاحب
-- المحل كان بيشوف «مقفول بإيدك» في صفحة و«مفتوح دلوقتي» في التانية في نفس
-- اللحظة. القاعدة من main: الحالة تتحسب في مكان واحد، والشاشات بتعرض نص بس.

create or replace function public._shop_open_state(p_shop_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    with t as (
        select extract(dow from (now() at time zone 'Africa/Cairo'))::integer as dow,
               (now() at time zone 'Africa/Cairo')::date as day,
               (now() at time zone 'Africa/Cairo')::time as at
    ), s as (
        select sh.id, sh.is_open, sh.open_override_on from public.shops sh where sh.id = p_shop_id
    ), h as (
        select row_to_json(x) as today
          from (select hh.weekday, hh.is_closed, hh.opens_at, hh.closes_at
                  from public.shop_hours hh, t
                 where hh.shop_id = p_shop_id and hh.weekday = t.dow) x
    ), n as (
        select count(*) as rows from public.shop_hours hh where hh.shop_id = p_shop_id
    ), calc as (
        select s.id, s.is_open, s.open_override_on, t.day, t.at, h.today, n.rows,
               case
                 when s.is_open is false then 'closed_manual'
                 when s.open_override_on = t.day then 'open'
                 when n.rows = 0 then 'no_hours'
                 when h.today is null then 'open'
                 when (h.today ->> 'is_closed')::boolean then 'closed_today'
                 when (h.today ->> 'closes_at')::time < (h.today ->> 'opens_at')::time then
                      case when t.at >= (h.today ->> 'opens_at')::time
                             or t.at < (h.today ->> 'closes_at')::time
                           then 'open' else 'closed_before_hours' end
                 when t.at >= (h.today ->> 'opens_at')::time
                  and t.at < (h.today ->> 'closes_at')::time then 'open'
                 when t.at < (h.today ->> 'opens_at')::time then 'closed_before_hours'
                 else 'closed_after_hours'
               end as state
          from s, t, h, n
    )
    select jsonb_build_object(
        'shop_id', calc.id,
        'state', calc.state,
        'is_open', calc.state = 'open',
        'is_open_column', calc.is_open,
        'has_hours', calc.rows > 0,
        'override_on', calc.open_override_on,
        'override_today', calc.open_override_on = calc.day,
        'day', calc.day,
        'at', to_char(calc.at, 'HH24:MI'),
        'today_is_closed', coalesce((calc.today ->> 'is_closed')::boolean, false),
        'opens_at', case when calc.today is not null and not (calc.today ->> 'is_closed')::boolean
                         then to_char((calc.today ->> 'opens_at')::time, 'HH24:MI') end,
        'closes_at', case when calc.today is not null and not (calc.today ->> 'is_closed')::boolean
                          then to_char((calc.today ->> 'closes_at')::time, 'HH24:MI') end
    )
    from calc;
$function$;

create or replace function public.shop_open_state(p_shop_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select public._shop_open_state(p_shop_id);
$function$;

-- نفس الحاسبة لمجموعة محلات (قوايم العميل): {shop_id: state}
create or replace function public.shops_open_states(p_shop_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
    from (
      select (public._shop_open_state(sid) ->> 'shop_id') as k,
             (public._shop_open_state(sid) ->> 'state') as v
        from unnest(coalesce(p_shop_ids, '{}'::uuid[])) as sid
    ) x
   where k is not null;
$function$;

-- الحالة المنطقية بقت مشتقة من الحاسبة، فمفيش مسار تاني يحسبها لوحده.
create or replace function public._shop_open_now(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce((public._shop_open_state(p_shop_id) ->> 'is_open')::boolean, false);
$function$;

-- «افتح النهاردة»: بتفتح المحل فعلاً (المفتاح اليدوي جزء من الحالة)، وبتتجاهل
-- مواعيد النهاردة بس.
create or replace function public.open_shop_today(p_shop_id uuid)
returns date
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_day date;
begin
    if not exists (select 1 from public.shop_members sm
                    where sm.shop_id = p_shop_id and sm.profile_id = auth.uid()) then
        raise exception 'NOT_A_SHOP_MEMBER';
    end if;
    v_day := (now() at time zone 'Africa/Cairo')::date;
    update public.shops
       set open_override_on = v_day, is_open = true, updated_at = now()
     where id = p_shop_id;
    return v_day;
end $function$;

-- «رجّع لمواعيدك»: بتمسح استثناء النهاردة، والمحل بيرجع يتبع مواعيده.
create or replace function public.shop_back_to_hours(p_shop_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if not exists (select 1 from public.shop_members sm
                    where sm.shop_id = p_shop_id and sm.profile_id = auth.uid()) then
        raise exception 'NOT_A_SHOP_MEMBER';
    end if;
    update public.shops
       set open_override_on = null, is_open = true, updated_at = now()
     where id = p_shop_id;
    return true;
end $function$;

grant execute on function public.shop_open_state(uuid) to authenticated, anon;
grant execute on function public.shops_open_states(uuid[]) to authenticated, anon;
grant execute on function public.shop_back_to_hours(uuid) to authenticated;
