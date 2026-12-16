-- 0161: "اللي له" رقم واحد في شاشتين
--
-- ops_couriers كانت بتحسب المستحق من أجور الرحلات بس، بينما courier_wallet بقت
-- بتشمل الصفوف اللي على حساب المنصة (platform_borne). يعني نفس المندوب يبان
-- له ٤٥ في تطبيقه وصفر في شاشة الأوبس. بقى فيه دالتين مشتركتين والاتنين
-- بيقروا منهم.

create or replace function public._courier_earnings_open_cents(p_profile_id uuid)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(amount_cents), 0)::integer
      from public.cash_ledger
     where courier_id = p_profile_id
       and status = 'open'
       and (kind = 'courier_delivery_earning' or platform_borne)
$function$;

create or replace function public._courier_earnings_settled_cents(p_profile_id uuid)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(amount_cents), 0)::integer
      from public.cash_ledger
     where courier_id = p_profile_id
       and status = 'settled'
       and kind = 'courier_delivery_earning'
$function$;

revoke all on function public._courier_earnings_open_cents(uuid) from public, anon, authenticated;
revoke all on function public._courier_earnings_settled_cents(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.courier_wallet()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_zone public.zones;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select z.* into v_zone
      from public.orders o join public.zones z on z.id = o.zone_id
     where o.courier_id = auth.uid()
     order by o.placed_at desc
     limit 1;
    if not found then
        -- لسه معملش توصيل: بناخد الزون اللي فيها أكتر محلات (المنطقة الشغالة)
        select z.* into v_zone
          from public.zones z
         where z.is_active
         order by (select count(*) from public.shops s where s.zone_id = z.id) desc,
                  z.created_at
         limit 1;
    end if;

    return jsonb_build_object(
        'is_available', (select coalesce(is_available, false) from public.couriers
                          where profile_id = auth.uid()),
        'is_suspended', (select coalesce(is_suspended, false) from public.couriers
                          where profile_id = auth.uid()),
        'suspended_reason', (select suspended_reason from public.couriers
                              where profile_id = auth.uid()),
        'deliveries_total', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'),
        'deliveries_today', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'
                                and delivered_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo'),
        -- اللي ليه عند المنصة: أجور الرحلات + أي فلوس دفعها من جيبه في أوردر
        -- المنصة لغته (platform_borne)، لحد ما التسوية تصرفها.
        'earning_open_cents', public._courier_earnings_open_cents(auth.uid()),
        'earning_settled_cents', public._courier_earnings_settled_cents(auth.uid()),
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()),
        'cash_limit_cents', coalesce(v_zone.courier_cash_limit_cents, 0),
        'capacity_stops', public.courier_capacity_stops(auth.uid()),
        'active_stops', public.courier_active_stops(auth.uid()));
end $function$;

CREATE OR REPLACE FUNCTION public.ops_couriers()
 RETURNS TABLE(profile_id uuid, full_name text, phone text, is_available boolean, is_suspended boolean, review_status text, rating_avg numeric, rating_count integer, capacity_stops integer, open_cash_cents integer, cancelled_debt_cents integer, earnings_open_cents integer, earnings_settled_cents integer, active_orders integer, delivered_orders integer, last_seen_at timestamp with time zone, created_at timestamp with time zone, availability_changed_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
    perform public._ops_guard();
    return query
    select k.profile_id, p.full_name, p.phone, k.is_available, k.is_suspended, k.review_status,
           k.rating_avg, k.rating_count, k.capacity_stops,
           public.courier_open_cash_cents(k.profile_id),
           public.courier_cancelled_debt_cents(k.profile_id),
           public._courier_earnings_open_cents(k.profile_id),
           public._courier_earnings_settled_cents(k.profile_id),
           coalesce((select count(distinct o.id)::int from public.orders o
                      where o.courier_id = k.profile_id
                        and o.status in ('assigned', 'picking_up', 'delivering')), 0),
           coalesce((select count(*)::int from public.orders o
                      where o.courier_id = k.profile_id and o.status = 'delivered'), 0),
           (select cl.seen_at from public.courier_locations cl where cl.courier_id = k.profile_id) as last_seen_at, k.created_at,
           k.availability_changed_at
      from public.couriers k join public.profiles p on p.id = k.profile_id
     order by k.created_at desc;
end $function$;
