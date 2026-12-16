-- 0056 ops courier list carries is_suspended
drop function if exists public.ops_couriers();
create or replace function public.ops_couriers()
returns table (
    profile_id uuid, full_name text, phone text, is_available boolean, is_suspended boolean, review_status text,
    rating_avg numeric, rating_count integer, capacity_stops integer,
    cash_in_hand_cents integer, earning_open_cents integer, earning_settled_cents integer,
    active_stops integer, deliveries_total integer, last_seen_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    return query
    select k.profile_id, p.full_name, p.phone, k.is_available, k.is_suspended, k.review_status,
           k.rating_avg, k.rating_count, k.capacity_stops,
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'open'
                        and l.kind in ('courier_collected_delivery', 'courier_collected_customer')), 0),
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'open' and l.kind = 'courier_delivery_earning'), 0),
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'settled' and l.kind = 'courier_delivery_earning'), 0),
           coalesce((select count(distinct o.id)::int from public.orders o
                      where o.courier_id = k.profile_id and o.status in ('assigned', 'picking_up', 'delivering')), 0),
           coalesce((select count(*)::int from public.orders o where o.courier_id = k.profile_id and o.status = 'delivered'), 0),
           k.last_seen_at, k.created_at
      from public.couriers k join public.profiles p on p.id = k.profile_id
     order by k.created_at desc;
end $$;

grant execute on function public.ops_couriers() to authenticated;
notify pgrst, 'reload schema';
