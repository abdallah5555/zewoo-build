-- Two counters the owner asked for, both resetting at Cairo midnight:
-- the courier's net delivery earnings for today with a trip-by-trip log, and the
-- shop's sales for today with what it still has to send back taken off.
--
-- The courier's figure never hides a gap: a delivered trip with no recorded fee is
-- counted out loud, so the number cannot quietly read lower than what he earned.

create or replace function public._refund_shop_payment(p_order_shop_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop public.order_shops;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then return; end if;
    if v_shop.payment_method <> 'wallet' then return; end if;
    if v_shop.payment_status not in ('transfer_claimed', 'transfer_confirmed') then return; end if;

    update public.order_shops set payment_status = 'refunded' where id = p_order_shop_id;
    update public.payments
       set status = 'refunded', refunded_at = now(), refunded_by = auth.uid(),
           note = coalesce(nullif(note, ''), 'refund recorded: the order ended before delivery')
     where order_shop_id = p_order_shop_id;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role,
                                     event, from_state, to_state, note)
    values (v_shop.order_id, p_order_shop_id, auth.uid(), public.my_role(),
            'payment_refund_recorded', v_shop.payment_status, 'refunded',
            'refund recorded: the order ended before delivery');
end $function$;

create or replace function public.courier_day()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
    v_trips jsonb;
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
               o.delivery_fee_cents as fee_cents,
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

    select count(*),
           coalesce(sum((x ->> 'fee_cents')::integer) filter (where (x ->> 'fee_recorded')::boolean), 0),
           count(*) filter (where not (x ->> 'fee_recorded')::boolean),
           coalesce(sum((x ->> 'fee_cents')::integer) filter (where not (x ->> 'fee_recorded')::boolean), 0)
      into v_count, v_earn, v_unrec, v_unrec_sum
      from jsonb_array_elements(v_trips) x;

    return jsonb_build_object(
        'day_start', v_start,
        'trips', v_trips,
        'trips_count', v_count,
        'earning_cents', v_earn,
        'unrecorded_count', v_unrec,
        'unrecorded_cents', v_unrec_sum,
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()));
end $function$;

grant execute on function public.courier_day() to authenticated;

create or replace function public.shop_day(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
    v_count integer := 0;
    v_sold  integer := 0;
    v_orders jsonb := '[]'::jsonb;
    v_refund_count integer := 0;
    v_refund_sum integer := 0;
    v_refunds jsonb := '[]'::jsonb;
begin
    if not (public.my_role() = 'ops' or public.is_shop_member(p_shop_id)) then
        raise exception 'NOT_ALLOWED';
    end if;

    select count(*), coalesce(sum(os.subtotal_cents), 0)
      into v_count, v_sold
      from public.order_shops os
      join public.orders o on o.id = os.order_id
     where os.shop_id = p_shop_id
       and os.created_at >= v_start
       and os.status not in ('rejected', 'dropped')
       and o.status not in ('cancelled', 'failed');

    select coalesce(jsonb_agg(row_to_json(t) order by t.at desc), '[]'::jsonb) into v_orders
      from (
        select o.code, o.status as order_status, os.status as stop_status,
               os.subtotal_cents, os.payment_method, os.payment_status,
               os.created_at as at
          from public.order_shops os
          join public.orders o on o.id = os.order_id
         where os.shop_id = p_shop_id
           and os.created_at >= v_start
         order by os.created_at desc
         limit 50
      ) t;

    -- Anything still owed back, whatever day it came from: the money is with the
    -- shop until it sends it, so it stays on the counter until ops closes it.
    select count(*), coalesce(sum(os.subtotal_cents), 0)
      into v_refund_count, v_refund_sum
      from public.order_shops os
     where os.shop_id = p_shop_id
       and os.payment_status = 'refunded'
       and os.refund_returned_at is null;

    select coalesce(jsonb_agg(row_to_json(r) order by r.at), '[]'::jsonb) into v_refunds
      from (
        select o.code, os.subtotal_cents as amount_cents, os.created_at as at,
               pr.full_name as customer_name, pr.phone as customer_phone
          from public.order_shops os
          join public.orders o on o.id = os.order_id
          left join public.profiles pr on pr.id = o.customer_id
         where os.shop_id = p_shop_id
           and os.payment_status = 'refunded'
           and os.refund_returned_at is null
      ) r;

    return jsonb_build_object(
        'day_start', v_start,
        'orders_count', v_count,
        'sold_cents', v_sold,
        'refund_owed_count', v_refund_count,
        'refund_owed_cents', v_refund_sum,
        'net_cents', v_sold - v_refund_sum,
        'orders', v_orders,
        'refunds', v_refunds);
end $function$;

grant execute on function public.shop_day(uuid) to authenticated;
