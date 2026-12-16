-- 0088 — "today" starts at midnight in Cairo, not at midnight UTC
-- The database runs in UTC, so date_trunc('day', now()) was 02:00 in Cairo: between
-- midnight and 2am the courier's "today" still counted last night's deliveries, and
-- the ops board's delivered-today and earnings-today lines were off by the same two
-- hours. Both functions now cut the day at Cairo midnight. Counts only, no money
-- rows and no fee logic.

begin;

create or replace function public.ops_board()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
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
end $$;

create or replace function public.courier_wallet()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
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
        'earning_open_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                where courier_id = auth.uid()
                                  and kind = 'courier_delivery_earning' and status = 'open'),
        'earning_settled_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                   where courier_id = auth.uid()
                                     and kind = 'courier_delivery_earning' and status = 'settled'),
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()),
        'cash_limit_cents', coalesce(v_zone.courier_cash_limit_cents, 0),
        'capacity_stops', public.courier_capacity_stops(auth.uid()),
        'active_stops', public.courier_active_stops(auth.uid()));
end $$;

notify pgrst, 'reload schema';
commit;
