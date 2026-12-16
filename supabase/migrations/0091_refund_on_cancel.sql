-- A cancelled order that the customer had already transferred for left the money
-- with the shop and nothing on any screen said so.
--
-- Now the cancellation records the refund on each affected stop, the shop's side
-- shows the line that it owes the customer the money back by transfer, and ops
-- gets a queue it can close when the shop actually sends it.

alter table public.order_shops add column if not exists refund_returned_at timestamptz;

comment on column public.order_shops.refund_returned_at is
  'When ops confirmed the shop sent a cancelled order''s transfer back to the customer. Null with payment_status = refunded means the shop still owes it.';

CREATE OR REPLACE FUNCTION public.order_transition(p_order_id uuid, p_target text, p_note text DEFAULT NULL::text, p_code text DEFAULT NULL::text, p_courier_id uuid DEFAULT NULL::uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order    public.orders;
    v_actor    uuid := auth.uid();
    v_role     text := public.my_role();
    v_ops      boolean := (public.my_role() = 'ops');
    v_customer boolean;
    v_courier  boolean;
    v_blocking integer;
    v_notready integer;
    v_unclosed integer;
    v_picked   integer;
    v_code     text;
    v_ref      record;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.status = p_target then raise exception 'ORDER_ALREADY_%', p_target; end if;
    if v_order.status in ('delivered', 'cancelled', 'failed') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    v_customer := (v_order.customer_id = v_actor);
    v_courier  := (v_order.courier_id is not null and v_order.courier_id = v_actor);

    if p_target = 'confirmed' then
        if v_order.status <> 'placed' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or public.is_order_shop_member(p_order_id)) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_blocking from public.order_shops
         where order_id = p_order_id and status = 'pending';
        if v_blocking > 0 then raise exception 'SHOPS_NOT_ALL_ACCEPTED'; end if;

    elsif p_target = 'ready' then
        if v_order.status <> 'confirmed' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or public.is_order_shop_member(p_order_id)) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_notready from public.order_shops
         where order_id = p_order_id and status not in ('dropped', 'rejected', 'ready');
        if v_notready > 0 then raise exception 'SHOPS_NOT_ALL_READY'; end if;

    elsif p_target = 'assigned' then
        if v_order.status <> 'ready' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if v_ops then
            if p_courier_id is null then raise exception 'COURIER_REQUIRED'; end if;
        else
            if v_role <> 'courier' then raise exception 'NOT_ALLOWED'; end if;
            if not exists (select 1 from public.order_offers
                           where order_id = p_order_id
                             and courier_id = v_actor and response = 'accepted') then
                raise exception 'NO_ACCEPTED_OFFER';
            end if;
            p_courier_id := v_actor;
        end if;
        update public.orders
           set courier_id = p_courier_id, assigned_at = now(), updated_at = now()
         where id = p_order_id;
        update public.couriers
           set first_order_at = coalesce(first_order_at, now())
         where profile_id = p_courier_id;

    elsif p_target = 'picking_up' then
        if v_order.status not in ('assigned', 'ready', 'confirmed') then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_picked from public.order_shops
         where order_id = p_order_id and picked_up_at is not null;
        if v_picked = 0 then raise exception 'NOTHING_PICKED_UP_YET'; end if;

    elsif p_target = 'delivering' then
        if v_order.status not in ('picking_up', 'assigned') then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_blocking from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected')
           and picked_up_at is null;
        if v_blocking > 0 then raise exception 'SHOPS_NOT_ALL_PICKED_UP'; end if;

    elsif p_target = 'delivered' then
        if v_order.status <> 'delivering' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if v_ops then
            null;
        elsif v_courier then
            select code into v_code from public.order_codes where order_id = p_order_id;
            if p_code is null or v_code is null or p_code <> v_code then
                raise exception 'WRONG_DELIVERY_CODE';
            end if;
        else
            raise exception 'NOT_ALLOWED';
        end if;
        select count(*) into v_unclosed from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected')
           and payment_status not in ('cash_collected', 'transfer_confirmed');
        if v_unclosed > 0 then raise exception 'PAYMENT_NOT_CLOSED'; end if;

    elsif p_target = 'failed' then
        if v_order.status not in ('assigned', 'picking_up', 'delivering') then
            raise exception 'BAD_FROM_%', v_order.status;
        end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        if p_note is null or length(btrim(p_note)) = 0 then raise exception 'NOTE_REQUIRED'; end if;

    elsif p_target = 'cancelled' then
        if v_order.status not in ('placed', 'confirmed', 'ready', 'assigned') then
            -- العميل بيشوف رسالة مفهومة لو المندوب خد الأوردر، مش كود داخلي.
            select count(*) into v_picked from public.order_shops
             where order_id = p_order_id and picked_up_at is not null;
            if v_picked > 0 then raise exception 'ALREADY_PICKED_UP_CANNOT_CANCEL'; end if;
            raise exception 'BAD_FROM_%', v_order.status;
        end if;
        if not (v_ops or v_customer) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_picked from public.order_shops
         where order_id = p_order_id and picked_up_at is not null;
        if v_picked > 0 then raise exception 'ALREADY_PICKED_UP_CANNOT_CANCEL'; end if;

    else
        raise exception 'UNKNOWN_TARGET_%', p_target;
    end if;

    update public.orders
       set status = p_target,
           updated_at = now(),
           ready_at = case when p_target = 'ready' then now() else ready_at end,
           delivered_at = case when p_target = 'delivered' then now() else delivered_at end,
           closed_at = case when p_target in ('delivered', 'cancelled', 'failed') then now() else closed_at end
     where id = p_order_id;

    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null
       and p_target in ('delivered', 'cancelled', 'failed');

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, v_actor, v_role, 'order_' || p_target, v_order.status, p_target, p_note);

    -- Money the customer already sent must go back to him. A wallet transfer that
    -- was claimed or confirmed stays with the shop, so it is recorded as a refund
    -- the moment the order is cancelled; the shop sees the line and ops sees a flag.
    if p_target = 'cancelled' then
        for v_ref in select id from public.order_shops where order_id = p_order_id loop
            perform public._refund_shop_payment(v_ref.id);
        end loop;
    end if;

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $function$;


-- What the shop still has to send back, and what it already sent.
create or replace function public.ops_refunds()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_owed jsonb;
    v_done jsonb;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    select coalesce(jsonb_agg(row_to_json(x) order by x.since), '[]'::jsonb) into v_owed
      from (
        select os.id as order_shop_id, o.code, os.shop_id, s.name as shop_name,
               s.wallet_number, pr.full_name as customer_name, pr.phone as customer_phone,
               os.subtotal_cents as amount_cents, pay.refunded_at as since
          from public.order_shops os
          join public.orders o on o.id = os.order_id
          left join public.shops s on s.id = os.shop_id
          left join public.profiles pr on pr.id = o.customer_id
          left join public.payments pay on pay.order_shop_id = os.id
         where os.payment_status = 'refunded' and os.refund_returned_at is null
      ) x;

    select coalesce(jsonb_agg(row_to_json(y) order by y.since desc), '[]'::jsonb) into v_done
      from (
        select os.id as order_shop_id, o.code, os.shop_id, s.name as shop_name,
               os.subtotal_cents as amount_cents, os.refund_returned_at as since
          from public.order_shops os
          join public.orders o on o.id = os.order_id
          left join public.shops s on s.id = os.shop_id
         where os.payment_status = 'refunded' and os.refund_returned_at is not null
         order by os.refund_returned_at desc
         limit 20
      ) y;

    return jsonb_build_object('owed', v_owed, 'returned', v_done);
end $function$;

grant execute on function public.ops_refunds() to authenticated;

create or replace function public.ops_mark_refund_returned(p_order_shop_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop public.order_shops;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    if v_shop.payment_status <> 'refunded' then
        raise exception 'NOTHING_TO_RETURN_%', v_shop.payment_status;
    end if;
    if v_shop.refund_returned_at is not null then raise exception 'ALREADY_RETURNED'; end if;

    update public.order_shops set refund_returned_at = now() where id = p_order_shop_id;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state, note)
    values (v_shop.order_id, p_order_shop_id, auth.uid(), public.my_role(),
            'refund_returned', 'refunded', 'refunded', 'ops: the shop sent the money back');
end $function$;

grant execute on function public.ops_mark_refund_returned(uuid) to authenticated;
