-- 0281: إصلاح فوري للحاسبة — المحل اللي ماعندوش مواعيد كان بيرجّع null
-- (الـCTE بتاعة اليوم بترجع صفر صفوف لما مفيش صف مواعيد، فالـjoin كله بيقفل).
-- الأثر: `_shop_open_now` كان بيرجع false لكل محل بدون مواعيد، يعني السيرفر
-- كان بيرفض أوردرات ٢١ محل مفتوح. الحاسبة لازم ترجّع صف واحد دايماً.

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
        select (
            select row_to_json(x)
              from (select hh.weekday, hh.is_closed, hh.opens_at, hh.closes_at
                      from public.shop_hours hh, t
                     where hh.shop_id = p_shop_id and hh.weekday = t.dow) x
        ) as today
    ), n as (
        select count(*) as rows from public.shop_hours hh where hh.shop_id = p_shop_id
    ), calc as (
        select s.id, s.is_open, s.open_override_on, t.day, t.at, h.today, n.rows,
               case
                 when s.is_open is false then 'closed_manual'
                 when s.open_override_on = t.day then 'open'
                 when n.rows = 0 then 'open'  -- مفيش مواعيد = مفتوح دايماً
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
