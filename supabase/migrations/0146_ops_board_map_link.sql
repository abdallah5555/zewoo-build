-- 0146: ops_board بيضيف لينك الخريطة جنب العنوان
--
-- ليه: اسم المنطقة وحده واسع («من المرج الجديدة للخانكة»)، فالمشغّل مش قادر
-- يفرّق بين عنوانين. الإحداثيات موجودة أصلاً على الأوردر، فبنبني منها لينك
-- خريطة مجاني ومن غير أي خدمة مدفوعة. الحقل: dropoff_map_url، وبيبقى null لو
-- الأوردر ملوش إحداثيات. باقي الشكل زي ما هو.

-- 0145: ops_board بيقول الأوردر تابع لأنهي منطقة
--
-- ليه: صف الأوردر في لوحة الأوبس كان فيه العنوان النصي بس، فالمشغّل بيشوف
-- «شارع 9، عمارة 12» وما يعرفش دي فين. الأوردر مش بيخزّن حي ولا مدينة خالص،
-- اللي بيخزنه فعلاً هو zone_id، والمنطقة نفسها ليها اسم في zones. فبنضيف
-- الاسم الحقيقي مش حي مخترع من نص العنوان.
--
-- الحقل الجديد: dropoff_zone = اسم المنطقة (zones.name)، وبيظهر في صفوف
-- الأوردر في 'ready' و'on_the_road'. باقي الشكل زي ما هو.

create or replace function public.ops_board()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
            'cash_in_hand_cents', (select coalesce(sum(case when kind = 'courier_paid_shop' then amount_cents
                                                            when kind = 'courier_collected_customer' then -amount_cents
                                                            else 0 end), 0)
                                    from public.cash_ledger where status = 'open'),
            'earnings_today_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                      where kind = 'courier_delivery_earning' and created_at >= v_today)),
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
