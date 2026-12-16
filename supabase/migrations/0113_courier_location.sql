-- 0113: the courier's live position, readable only by the people entitled to it.
--
-- What I found before changing anything: the position lived in last_lat, last_lng
-- and last_seen_at on public.couriers, and couriers_read lets anyone who
-- can_see_profile(courier) read the whole row. can_see_profile is true for every
-- customer who ever had an order with that courier and every shop member who
-- ever shipped with them, so a customer could read the courier's last known
-- position days after the delivery, and so could any shop. That is not what he
-- asked for, and the columns cannot be hidden while they sit on a row other
-- people are entitled to read. The position moves to its own table.

create table if not exists public.courier_locations (
  courier_id uuid primary key references public.couriers(profile_id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  seen_at timestamptz not null default now()
);

alter table public.courier_locations enable row level security;
revoke all on public.courier_locations from public, anon;
grant select on public.courier_locations to authenticated;

-- مندوب بيشوف مكانه، الأوبس بيشوف الكل، والعميل بيشوف مندوبه بس وهو شايل أوردره
-- فعلاً. أي حد تاني ما يشوفش حاجة.
drop policy if exists courier_locations_read on public.courier_locations;
create policy courier_locations_read on public.courier_locations
  for select to authenticated
  using (
    courier_id = auth.uid()
    or is_ops()
    or exists (
      select 1
        from public.orders o
       where o.courier_id = courier_locations.courier_id
         and o.customer_id = auth.uid()
         and o.status in ('assigned', 'picking_up', 'delivering')
    )
  );

insert into public.courier_locations (courier_id, lat, lng, seen_at)
select k.profile_id, k.last_lat, k.last_lng, coalesce(k.last_seen_at, now())
  from public.couriers k
 where k.last_lat is not null and k.last_lng is not null
on conflict (courier_id) do nothing;

create or replace function public.courier_set_location(p_lat double precision, p_lng double precision)
returns void
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $function$
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    if not exists (select 1 from public.couriers where profile_id = auth.uid()) then
        raise exception 'COURIER_NOT_FOUND';
    end if;

    insert into public.courier_locations (courier_id, lat, lng, seen_at)
    values (auth.uid(), p_lat, p_lng, now())
    on conflict (courier_id) do update
       set lat = excluded.lat, lng = excluded.lng, seen_at = now();
end $function$;

-- نفس الشكل اللي شاشة الأوبس بتقراه، بس من الجدول الجديد.
CREATE OR REPLACE FUNCTION public.ops_couriers()
 RETURNS TABLE(profile_id uuid, full_name text, phone text, is_available boolean, is_suspended boolean, review_status text, rating_avg numeric, rating_count integer, capacity_stops integer, cash_in_hand_cents integer, cancelled_debt_cents integer, earning_open_cents integer, earning_settled_cents integer, active_stops integer, deliveries_total integer, last_seen_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
    perform public._ops_guard();
    return query
    select k.profile_id, p.full_name, p.phone, k.is_available, k.is_suspended, k.review_status,
           k.rating_avg, k.rating_count, k.capacity_stops,
           public.courier_open_cash_cents(k.profile_id),
           public.courier_cancelled_debt_cents(k.profile_id),
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'open'
                        and l.kind = 'courier_delivery_earning'), 0),
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'settled'
                        and l.kind = 'courier_delivery_earning'), 0),
           coalesce((select count(distinct o.id)::int from public.orders o
                      where o.courier_id = k.profile_id
                        and o.status in ('assigned', 'picking_up', 'delivering')), 0),
           coalesce((select count(*)::int from public.orders o
                      where o.courier_id = k.profile_id and o.status = 'delivered'), 0),
           (select cl.seen_at from public.courier_locations cl where cl.courier_id = k.profile_id) as last_seen_at, k.created_at
      from public.couriers k join public.profiles p on p.id = k.profile_id
     order by k.created_at desc;
end $function$;

-- ومفيش مكان للمكان على صف المندوب بعد كده.
alter table public.couriers
  drop column if exists last_lat,
  drop column if exists last_lng,
  drop column if exists last_seen_at;
