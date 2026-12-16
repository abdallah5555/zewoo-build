-- 0162: أرباح النهاردة تعريف واحد: الرحلات اللي اتسلّمت
--
-- ليه: اللوحة كانت بتجمع أي سطر أجرة اتكتب النهاردة، وcourier_day بتجمع أجور
-- الرحلات اللي اتسلّمت. في يوم فيه إلغاء بعد الاستلام الرقمين بيختلفوا، والمندوب
-- والأوبس بيبصوا على نفس اليوم ويشوفوا رقمين. التعريف بقى واحد في دالة واحدة
-- _delivered_earnings_cents، والاتنين بيقروا منها. سطر الإلغاء بعد الاستلام
-- بيفضل ظاهر في مكانه في courier_day، بس مش داخل في رقم الأرباح.

create or replace function public._delivered_earnings_cents(p_profile_id uuid, p_from timestamptz)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(l.amount_cents), 0)::integer
      from public.orders o
      join public.cash_ledger l
        on l.order_id = o.id and l.kind = 'courier_delivery_earning'
     where o.status = 'delivered'
       and o.delivered_at >= p_from
       and (p_profile_id is null or o.courier_id = p_profile_id)
$function$;

revoke all on function public._delivered_earnings_cents(uuid, timestamptz) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.courier_day()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
    v_trips jsonb;
    v_cancelled jsonb;
    v_count integer;
    v_earn  integer;
    v_unrec integer;
    v_unrec_sum integer;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select coalesce(jsonb_agg(row_to_json(t) order by t.delivered_at), '[]'::jsonb) into v_trips
      from (
        select o.id as order_id,
               o.code,
               o.delivered_at,
               o.kind,
               -- الأجرة بتتقرا من الدفتر زي الإجمالي بالظبط، ولو مفيش سطر
               -- مسجل بترجع لرسم التوصيل بتاع الأوردر عشان خانة «لسه ما اتسجلش».
               coalesce((select l.amount_cents from public.cash_ledger l
                          where l.order_id = o.id and l.kind = 'courier_delivery_earning'
                          limit 1), o.delivery_fee_cents) as fee_cents,
               exists (select 1 from public.cash_ledger l
                        where l.order_id = o.id and l.kind = 'courier_delivery_earning') as fee_recorded,
               exists (select 1 from public.cash_ledger l
                        where l.order_id = o.id and l.kind = 'courier_collected_delivery') as fee_collected,
               (select count(*) from public.order_shops os
                 where os.order_id = o.id and os.status not in ('dropped', 'rejected')) as stops
          from public.orders o
         where o.courier_id = auth.uid()
           and o.status = 'delivered'
           and o.delivered_at >= v_start
      ) t;

    -- الملغي وهو ماسكه: last_courier_id بيفضل بعد الإلغاء (0142)، فالسجل
    -- بيلاقيه حتى لو التليفون كان مقفول وقت الإلغاء.
    select coalesce(jsonb_agg(row_to_json(c) order by c.closed_at), '[]'::jsonb) into v_cancelled
      from (
        select o.id as order_id,
               o.code,
               o.status,
               o.cancel_reason,
               coalesce(o.closed_at, o.updated_at) as closed_at,
               coalesce((select l.amount_cents from public.cash_ledger l
                          where l.order_id = o.id and l.kind = 'courier_delivery_earning'
                          limit 1), 0) as fee_cents,
               exists (select 1 from public.cash_ledger l
                        where l.order_id = o.id and l.kind = 'courier_delivery_earning') as fee_recorded,
               (select count(*) from public.order_shops os
                 where os.order_id = o.id and os.picked_up_at is not null) as picked_stops
          from public.orders o
         where o.last_courier_id = auth.uid()
           and o.status in ('cancelled', 'failed')
           and coalesce(o.closed_at, o.updated_at) >= v_start
      ) c;

    select count(*),
           public._delivered_earnings_cents(auth.uid(), v_start),
           count(*) filter (where not (x ->> 'fee_recorded')::boolean),
           coalesce(sum((x ->> 'fee_cents')::integer) filter (where not (x ->> 'fee_recorded')::boolean), 0)
      into v_count, v_earn, v_unrec, v_unrec_sum
      from jsonb_array_elements(v_trips) x;

    return jsonb_build_object(
        'day_start', v_start,
        'trips', v_trips,
        'cancelled_trips', v_cancelled,
        'trips_count', v_count,
        'earning_cents', v_earn,
        'unrecorded_count', v_unrec,
        'unrecorded_cents', v_unrec_sum,
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()));
end $function$;

CREATE OR REPLACE FUNCTION public.ops_board()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_today timestamptz := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    perform public.dispatch_sweep(4);

    return jsonb_build_object(
        'counts', jsonb_build_object(
            'placed',      (select count(*) from public.orders
                             where status = 'placed' and courier_id is null),
            'confirmed',   (select count(*) from public.orders
                             where status = 'confirmed' and courier_id is null),
            'ready',       (select count(*) from public.orders
                             where status = 'ready' and courier_id is null),
            'on_the_road', (select count(*) from public.orders
                             where courier_id is not null
                               and status not in ('delivered', 'cancelled', 'failed')),
            'needs_help',  (select count(*) from public.orders
                             where needs_help and status not in ('delivered', 'cancelled', 'failed')),
            'delivered_today', (select count(*) from public.orders
                                 where status = 'delivered' and delivered_at >= v_today)),
        'money', jsonb_build_object(
            -- الكاش اللي في إيد السواقين فعلاً. الصفوف اللي على حساب المنصة
            -- (platform_borne) مش في إيد حد، فما تتجمعش هنا.
            'cash_in_hand_cents', public._courier_cash_cents(null, false),
            -- فلوس لسه في رقبة المنصة للسواقين ومحتاجة تتصرف.
            'owed_to_couriers_cents', public.owed_to_couriers_cents(),
            -- أرباح النهاردة = أجور الرحلات اللي اتسلّمت، نفس تعريف courier_day.
            'earnings_today_cents', public._delivered_earnings_cents(null, v_today)),
        'ready', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_id', o.id,
                       'code', o.code,
                       'shops_count', o.shops_count,
                       'delivery_fee_cents', o.delivery_fee_cents,
                       'total_cents', o.total_cents,
                       'payment_mode', o.payment_mode,
                       'dropoff_address', o.delivery_address_text,
                       'dropoff_zone', (select z.name from public.zones z where z.id = o.zone_id),
                       'dropoff_map_url', case
                           when o.delivery_lat is not null and o.delivery_lng is not null
                           then 'https://www.google.com/maps/search/?api=1&query='
                                || o.delivery_lat::text || ',' || o.delivery_lng::text
                           else null end,
                       'needs_help', o.needs_help,
                       'waiting_minutes', greatest(0, floor(extract(epoch from (now() - o.ready_at)) / 60)::int))
                   order by o.needs_help desc, o.ready_at)
              from public.orders o
             where o.status = 'ready' and o.courier_id is null), '[]'::jsonb),
        'on_the_road', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_id', o.id,
                       'code', o.code,
                       'status', o.status,
                       'shops_count', o.shops_count,
                       'delivery_fee_cents', o.delivery_fee_cents,
                       'dropoff_address', o.delivery_address_text,
                       'dropoff_zone', (select z.name from public.zones z where z.id = o.zone_id),
                       'dropoff_map_url', case
                           when o.delivery_lat is not null and o.delivery_lng is not null
                           then 'https://www.google.com/maps/search/?api=1&query='
                                || o.delivery_lat::text || ',' || o.delivery_lng::text
                           else null end,
                       'courier_name', (select p.full_name from public.profiles p where p.id = o.courier_id),
                       'needs_help', o.needs_help)
                   order by o.assigned_at desc nulls last)
              from public.orders o
             where o.courier_id is not null
               and o.status not in ('delivered', 'cancelled', 'failed')), '[]'::jsonb),
        'couriers', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'profile_id', c.profile_id,
                       'name', coalesce(p.full_name, p.role),
                       'is_available', c.is_available,
                       'active_stops', public.courier_active_stops(c.profile_id),
                       'capacity_stops', public.courier_capacity_stops(c.profile_id),
                       'cash_in_hand_cents', public.courier_open_cash_cents(c.profile_id),
                       'rating_avg', c.rating_avg,
                       'deliveries_today', (select count(*) from public.orders o
                                             where o.courier_id = c.profile_id
                                               and o.status = 'delivered'
                                               and o.delivered_at >= v_today))
                   order by c.is_available desc, c.profile_id)
              from public.couriers c
              join public.profiles p on p.id = c.profile_id), '[]'::jsonb),
        'shops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'shop_id', s.id,
                       'name', s.name,
                       'is_open', s.is_open,
                       'waiting_orders', (select count(*) from public.order_shops os
                                           where os.shop_id = s.id
                                             and os.status in ('pending', 'accepted', 'preparing')))
                   order by s.name)
              from public.shops s), '[]'::jsonb));
end $function$;
