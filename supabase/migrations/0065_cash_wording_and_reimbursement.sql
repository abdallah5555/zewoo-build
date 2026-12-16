-- 0065 — honest cash wording, no cash cap by default, and the one real reimbursement.
--
-- What changes here:
--   1. zones.courier_cash_limit_cents defaults to "no limit". The column and the
--      claim check stay exactly as they are; only the default moves.
--   2. ops_reimburse_cancelled_pickups: pays a courier back for a shop he paid in
--      cash on an order that was then cancelled or failed. Nothing is charged to
--      the customer; that decision is still open.
--   3. ops_couriers: "cash in hand" now uses the same formula as ops_board and the
--      courier wallet (+ paid_shop − collected_customer), so the screens agree, and
--      it reports the cancelled-order debt separately.
--   4. ops_zones / ops_zone_set_cash_limit: the per-zone cap is reachable from the
--      admin area.
--
-- ops_settle_courier_cash is untouched.

-- 1. No cash cap by default.
alter table public.zones alter column courier_cash_limit_cents set default 100000000;
update public.zones set courier_cash_limit_cents = 100000000 where courier_cash_limit_cents = 100000;

-- 2a. What a courier is owed back: cash he paid a shop for an order that then died.
create or replace function public.courier_cancelled_debt_cents(p_profile_id uuid)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(l.amount_cents), 0)::integer
      from public.cash_ledger l
      join public.orders o on o.id = l.order_id
     where l.courier_id = p_profile_id
       and l.status = 'open'
       and l.kind = 'courier_paid_shop'
       and o.status in ('cancelled', 'failed')
$function$;

-- 2b. Pay it back. Only those rows, nothing else.
create or replace function public.ops_reimburse_cancelled_pickups(p_courier_id uuid)
returns bigint
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_total bigint;
    v_row   record;
begin
    perform public._ops_guard();

    v_total := public.courier_cancelled_debt_cents(p_courier_id);
    if v_total = 0 then
        return 0;
    end if;

    for v_row in
        select l.id, l.order_id, l.amount_cents
          from public.cash_ledger l
          join public.orders o on o.id = l.order_id
         where l.courier_id = p_courier_id
           and l.status = 'open'
           and l.kind = 'courier_paid_shop'
           and o.status in ('cancelled', 'failed')
    loop
        update public.cash_ledger
           set status = 'settled',
               settled_at = now(),
               settled_by = auth.uid(),
               note = coalesce(nullif(note, '') || ' · ', '')
                      || 'reimbursed to the courier: order cancelled after pickup'
         where id = v_row.id;

        insert into public.order_events (order_id, actor_id, actor_role, event, note)
        values (v_row.order_id, auth.uid(), 'ops', 'cash_reimbursed_to_courier',
                format('paid back %s piastres to the courier', v_row.amount_cents));
    end loop;

    return v_total;
end $function$;

-- 3. Same "cash" figure everywhere, plus the cancelled-order debt.
drop function if exists public.ops_couriers();

create or replace function public.ops_couriers()
returns table(profile_id uuid, full_name text, phone text, is_available boolean, is_suspended boolean,
              review_status text, rating_avg numeric, rating_count integer, capacity_stops integer,
              cash_in_hand_cents integer, cancelled_debt_cents integer, earning_open_cents integer,
              earning_settled_cents integer, active_stops integer, deliveries_total integer,
              last_seen_at timestamp with time zone, created_at timestamp with time zone)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
           k.last_seen_at, k.created_at
      from public.couriers k join public.profiles p on p.id = k.profile_id
     order by k.created_at desc;
end $function$;

-- 4. The per-zone cap, readable and settable from the admin area.
create or replace function public.ops_zones()
returns table(id uuid, name text, is_active boolean, opens_at time without time zone,
              closes_at time without time zone, courier_cash_limit_cents integer, shops_count integer)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    perform public._ops_guard();
    return query
    select z.id, z.name, z.is_active, z.opens_at, z.closes_at, z.courier_cash_limit_cents,
           (select count(*)::int from public.shops s where s.zone_id = z.id)
      from public.zones z
     order by z.created_at;
end $function$;

create or replace function public.ops_zone_set_cash_limit(p_zone_id uuid, p_cents integer)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    perform public._ops_guard();
    if p_cents is null or p_cents <= 0 then
        raise exception 'BAD_CASH_LIMIT';
    end if;
    update public.zones set courier_cash_limit_cents = p_cents, updated_at = now() where id = p_zone_id;
    if not found then
        raise exception 'ZONE_NOT_FOUND';
    end if;
end $function$;

-- Grants: same shape as every other ops read, nothing to anon.
revoke all on function public.courier_cancelled_debt_cents(uuid) from public;
revoke all on function public.ops_reimburse_cancelled_pickups(uuid) from public;
revoke all on function public.ops_couriers() from public;
revoke all on function public.ops_zones() from public;
revoke all on function public.ops_zone_set_cash_limit(uuid, integer) from public;

grant execute on function public.courier_cancelled_debt_cents(uuid) to authenticated;
grant execute on function public.ops_reimburse_cancelled_pickups(uuid) to authenticated;
grant execute on function public.ops_couriers() to authenticated;
grant execute on function public.ops_zones() to authenticated;
grant execute on function public.ops_zone_set_cash_limit(uuid, integer) to authenticated;
