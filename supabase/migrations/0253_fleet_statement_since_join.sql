-- كشف الأسطول: الأوردرات اللي اتعملت قبل ما المندوب ينضم للأسطول ما بتعدّش عليه.
--
-- المشكلة: fleet_statement كان بيجمع كل أوردر مسلّم لأي مندوب نشط في الأسطول، من غير
-- ما يبص على fleet_members.joined_at. النتيجة: كابتن يضيف مندوب جديد، فتزيد أوردرات
-- الأسطول ومكسبه بأوردرات اتعملت قبل ما المندوب يدخل أصلًا. فلوس.
--
-- الإصلاح: كل تجميعة (المناديب، الأيام، الإجمالي) بتشترط o.delivered_at >= m.joined_at.
-- الـinterval الزمني (p_from/p_to) سايبه زي ما هو على o.created_at: ده مش جزء من الباج.

CREATE OR REPLACE FUNCTION public.fleet_statement(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid     uuid := auth.uid();
    v_fleet   public.fleets;
    v_plat    integer;
    v_drivers jsonb;
    v_days    jsonb;
    v_tot     jsonb;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;
    select * into v_fleet from public.fleets where captain_id = v_uid;
    if not found then raise exception 'NO_FLEET'; end if;
    select platform_commission_bps into v_plat from public.app_settings where id;

    with rows as (
        select m.courier_id,
               p.full_name,
               p.phone,
               o.id as order_id,
               o.created_at,
               public.fleet_order_earning(o.id) as earning
          from public.fleet_members m
          join public.profiles p on p.id = m.courier_id
          -- left join: المندوب اللي لسه معندوش أوردر في الفترة لازم يظهر بـ0.
          -- كان inner join، فالعدّاد يقول «3 مناديب» واللستة تقول «مفيش مناديب».
          left join public.orders o
                 on o.courier_id = m.courier_id
                and o.status = 'delivered'
                -- الأوردر بيعدّ على الأسطول من لحظة انضمام المندوب، مش من قبلها.
                and (m.joined_at is null or o.delivered_at >= m.joined_at)
                and o.created_at >= p_from
                and o.created_at < p_to
         where m.fleet_id = v_fleet.id
           and m.is_active
    )
    select jsonb_agg(jsonb_build_object(
               'courier_id', courier_id,
               'full_name', full_name,
               'phone', phone,
               'orders', orders,
               'gross_cents', gross,
               'captain_cut_cents', (gross * v_fleet.commission_bps) / 10000,
               'platform_cut_cents', (gross * coalesce(v_plat, 0)) / 10000,
               'driver_net_cents', gross
                   - (gross * v_fleet.commission_bps) / 10000
                   - (gross * coalesce(v_plat, 0)) / 10000
           ) order by gross desc)
      into v_drivers
      from (
        select courier_id, max(full_name) as full_name, max(phone) as phone,
               count(order_id) as orders, coalesce(sum(earning), 0) as gross
          from rows
         group by courier_id
      ) t;

    with rows as (
        select o.created_at, public.fleet_order_earning(o.id) as earning
          from public.fleet_members m
          join public.orders o on o.courier_id = m.courier_id
         where m.fleet_id = v_fleet.id
           and m.is_active
           and o.status = 'delivered'
           and (m.joined_at is null or o.delivered_at >= m.joined_at)
           and o.created_at >= p_from
           and o.created_at < p_to
    )
    select jsonb_agg(jsonb_build_object(
               'day', day,
               'orders', orders,
               'gross_cents', gross,
               'captain_cut_cents', (gross * v_fleet.commission_bps) / 10000
           ) order by day)
      into v_days
      from (
        select date_trunc('day', created_at)::date as day, count(*) as orders, sum(earning) as gross
          from rows group by 1
      ) t;

    select jsonb_build_object(
               'orders', coalesce(sum(earning), 0),
               'count', count(*)
           )
      into v_tot
      from (
        select public.fleet_order_earning(o.id) as earning
          from public.fleet_members m
          join public.orders o on o.courier_id = m.courier_id
         where m.fleet_id = v_fleet.id and m.is_active and o.status = 'delivered'
           and (m.joined_at is null or o.delivered_at >= m.joined_at)
           and o.created_at >= p_from and o.created_at < p_to
      ) t;

    return jsonb_build_object(
        'fleet', to_jsonb(v_fleet),
        'platform_commission_bps', coalesce(v_plat, 0),
        'from', p_from,
        'to', p_to,
        'drivers', coalesce(v_drivers, '[]'::jsonb),
        'days', coalesce(v_days, '[]'::jsonb),
        'totals', jsonb_build_object(
            'orders', coalesce((v_tot ->> 'count')::integer, 0),
            'gross_cents', coalesce((v_tot ->> 'orders')::integer, 0),
            'captain_cut_cents', (coalesce((v_tot ->> 'orders')::integer, 0) * v_fleet.commission_bps) / 10000,
            'platform_cut_cents', (coalesce((v_tot ->> 'orders')::integer, 0) * coalesce(v_plat, 0)) / 10000
        )
    );
end;
$function$

