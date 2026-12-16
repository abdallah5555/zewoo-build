-- 0054 courier suspension
alter table public.couriers add column if not exists is_suspended boolean not null default false;
alter table public.couriers add column if not exists suspended_at timestamptz;
alter table public.couriers add column if not exists suspended_reason text;


create or replace function public.courier_basket_feed()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_approved boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select (review_status = 'approved' and not is_suspended) into v_approved
      from public.couriers where profile_id = auth.uid();
    if coalesce(v_approved, false) is not true then return '[]'::jsonb; end if;

    perform public.dispatch_sweep(4);

    return coalesce((
        select jsonb_agg(public.courier_basket(o.id) order by o.needs_help desc, o.placed_at)
          from public.orders o
         where o.status in ('placed', 'confirmed', 'ready')
           and o.courier_id is null
           and not exists (select 1 from public.order_offers f
                            where f.order_id = o.id
                              and f.courier_id = auth.uid()
                              and f.response = 'rejected')
    ), '[]'::jsonb);
end $$;

create or replace function public.courier_claim_basket(p_order_id uuid)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_order   public.orders;
    v_zone    public.zones;
    v_cap     integer;
    v_stops   integer;
    v_baskets integer;
    v_cash    integer;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.courier_id is not null then raise exception 'ORDER_ALREADY_TAKEN'; end if;
    if v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_OPEN_%', v_order.status;
    end if;
    if not exists (select 1 from public.couriers
                    where profile_id = auth.uid() and review_status = 'approved' and not is_suspended) then
        raise exception 'COURIER_NOT_APPROVED';
    end if;

    v_cap   := public.courier_capacity_stops(auth.uid());
    v_stops := public.courier_active_stops(auth.uid());
    if v_stops + v_order.shops_count > v_cap then
        raise exception 'CAPACITY_EXCEEDED capacity=% active=%', v_cap, v_stops;
    end if;

    select count(*) into v_baskets from public.orders
     where courier_id = auth.uid()
       and status not in ('delivered', 'cancelled', 'failed')
       and shops_count > 1;
    if v_order.shops_count > 1 and v_baskets >= 2 then
        raise exception 'BASKET_LIMIT_REACHED';
    end if;

    if v_order.payment_mode = 'cash' then
        select * into v_zone from public.zones where id = v_order.zone_id;
        v_cash := public.courier_open_cash_cents(auth.uid());
        if v_cash + v_order.basket_total_cents > v_zone.courier_cash_limit_cents then
            raise exception 'CASH_LIMIT_REACHED open=% basket=%', v_cash, v_order.basket_total_cents;
        end if;
    end if;

    update public.orders
       set courier_id = auth.uid(), assigned_at = now(), updated_at = now()
     where id = p_order_id;
    update public.couriers
       set first_order_at = coalesce(first_order_at, now())
     where profile_id = auth.uid();

    insert into public.order_offers (order_id, courier_id, stops_count, cash_basket_cents,
                                     offered_at, expires_at, response, responded_at)
    values (p_order_id, auth.uid(), v_order.shops_count,
            case when v_order.payment_mode = 'cash' then v_order.basket_total_cents else 0 end,
            now(), now() + interval '120 seconds', 'accepted', now())
    on conflict (order_id, courier_id) do update
        set response = 'accepted', responded_at = now(), offered_at = now();

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state)
    values (p_order_id, auth.uid(), 'courier', 'courier_took_order', v_order.status, v_order.status);

    perform public._notify('status', p_order_id, 'assigned');

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $$;

create or replace function public._notify_couriers_new_order()
returns trigger
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_ids      uuid[];
    v_messages jsonb;
begin
    if new.status <> 'placed' then return null; end if;

    select array_agg(profile_id) into v_ids
      from public.couriers
     where review_status = 'approved' and not is_suspended;
    if v_ids is null or array_length(v_ids, 1) is null then return null; end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', 'أوردر جديد في المنطقة',
               'body', format('#%s · %s جنيه ليك', new.code, new.delivery_fee_cents / 100),
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('order_id', new.id)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = any(v_ids)
       and t.token like 'Expo%';
    if v_messages is null then return null; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
    return null;
exception
    when others then
        return null;
end $$;

create or replace function public._notify(
    p_kind text,
    p_order_id uuid,
    p_status text default null,
    p_shop_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_order    public.orders;
    v_ids      uuid[];
    v_title    text;
    v_body     text;
    v_messages jsonb;
begin
    select * into v_order from public.orders where id = p_order_id;
    if v_order.id is null then return; end if;

    if p_kind = 'placed' then
        -- المحل صاحب السطر هو اللي بيسمع، وقت ما السطر بتاعه يتكتب.
        select array_agg(distinct sm.profile_id) into v_ids
          from public.shop_members sm
         where sm.shop_id = p_shop_id;
        v_title := 'أوردر جديد';
        v_body  := format('أوردر #%s · %s جنيه', v_order.code, v_order.total_cents / 100);

    elsif p_status = 'ready' then
        -- الباسكت الجاهز بيتعرض على كل مندوب أونلاين.
        select array_agg(profile_id) into v_ids
          from public.couriers
         where is_available and not is_suspended and review_status = 'approved';
        v_title := 'باسكت جديد في المنطقة';
        v_body  := format('#%s · %s جنيه ليك', v_order.code, v_order.delivery_fee_cents / 100);

    elsif p_status = 'assigned' and v_order.courier_id is not null then
        v_ids   := array[v_order.courier_id, v_order.customer_id];
        v_title := 'باسكت اتسند';
        v_body  := format('#%s · %s جنيه ليك', v_order.code, v_order.delivery_fee_cents / 100);

    else
        v_ids   := array[v_order.customer_id];
        v_title := format('أوردر #%s', v_order.code);
        v_body  := 'حالة الأوردر: ' || coalesce(
            case p_status
                when 'confirmed'  then 'اتأكد'
                when 'ready'      then 'جاهز'
                when 'picking_up' then 'المندوب بيستلم'
                when 'delivering' then 'المندوب في الطريق إليك'
                when 'delivered'  then 'اتسلّم'
                when 'failed'     then 'فشل'
                when 'cancelled'  then 'اتلغى'
                else p_status
            end, p_status);
    end if;

    if v_ids is null or array_length(v_ids, 1) is null then return; end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', v_title,
               'body', v_body,
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('order_id', v_order.id)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = any(v_ids)
       and t.token like 'Expo%';

    if v_messages is null then return; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
exception
    when others then
        -- A failed push must never block an order.
        null;
end $$;

create or replace function public.accept_offer(p_offer_id uuid)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_offer   public.order_offers;
    v_order   public.orders;
    v_zone    public.zones;
    v_cap     integer;
    v_stops   integer;
    v_baskets integer;
    v_cash    integer;
begin
    select * into v_offer from public.order_offers where id = p_offer_id for update;
    if not found then raise exception 'OFFER_NOT_FOUND'; end if;
    if v_offer.courier_id <> auth.uid() then raise exception 'NOT_YOUR_OFFER'; end if;
    if v_offer.response is not null then raise exception 'OFFER_ALREADY_%', v_offer.response; end if;
    if v_offer.expires_at < now() then
        update public.order_offers set response = 'expired', responded_at = now()
         where id = p_offer_id;
        raise exception 'OFFER_EXPIRED';
    end if;

    select * into v_order from public.orders where id = v_offer.order_id for update;
    if v_order.status <> 'ready' then raise exception 'ORDER_NOT_READY_%', v_order.status; end if;
    if not exists (select 1 from public.couriers
                   where profile_id = auth.uid() and is_available and not is_suspended) then
        raise exception 'COURIER_NOT_AVAILABLE';
    end if;

    v_cap   := public.courier_capacity_stops(auth.uid());
    v_stops := public.courier_active_stops(auth.uid());
    if v_stops + v_order.shops_count > v_cap then
        raise exception 'CAPACITY_EXCEEDED capacity=% active=%', v_cap, v_stops;
    end if;

    select count(*) into v_baskets from public.orders
     where courier_id = auth.uid()
       and status in ('assigned','picking_up','delivering')
       and shops_count > 1;
    if v_order.shops_count > 1 and v_baskets >= 2 then
        raise exception 'BASKET_LIMIT_REACHED';
    end if;

    if v_order.payment_mode = 'cash' then
        select * into v_zone from public.zones where id = v_order.zone_id;
        v_cash := public.courier_open_cash_cents(auth.uid());
        if v_cash + v_order.basket_total_cents > v_zone.courier_cash_limit_cents then
            raise exception 'CASH_LIMIT_REACHED open=% basket=%', v_cash, v_order.basket_total_cents;
        end if;
    end if;

    update public.order_offers set response = 'accepted', responded_at = now()
     where id = p_offer_id;
    update public.order_offers set response = 'expired', responded_at = now()
     where order_id = v_offer.order_id and response is null and id <> p_offer_id;

    return public.order_transition(v_offer.order_id, 'assigned', null, null, auth.uid());
end $$;


create or replace function public.courier_set_availability(p_available boolean)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_suspended boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    select is_suspended into v_suspended from public.couriers where profile_id = auth.uid();
    if not found then raise exception 'COURIER_NOT_FOUND'; end if;
    if coalesce(v_suspended, false) and p_available then raise exception 'COURIER_SUSPENDED'; end if;
    update public.couriers set is_available = p_available where profile_id = auth.uid();
end $$;

create or replace function public.courier_my_status()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v jsonb;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    select jsonb_build_object('is_available', k.is_available, 'is_suspended', k.is_suspended,
        'suspended_at', k.suspended_at, 'suspended_reason', k.suspended_reason,
        'review_status', k.review_status)
      into v from public.couriers k where k.profile_id = auth.uid();
    return coalesce(v, '{}'::jsonb);
end $$;

drop function if exists public.ops_stop_courier(uuid, boolean);
create or replace function public.ops_stop_courier(p_courier_id uuid, p_stop boolean default true, p_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    update public.couriers
       set is_suspended = p_stop,
           is_available = case when p_stop then false else is_available end,
           suspended_at = case when p_stop then now() else null end,
           suspended_reason = case when p_stop then nullif(btrim(coalesce(p_reason, '')), '') else null end
     where profile_id = p_courier_id;
    if not found then raise exception 'COURIER_NOT_FOUND'; end if;
end $$;

grant execute on function public.courier_my_status() to authenticated;
grant execute on function public.ops_stop_courier(uuid, boolean, text) to authenticated;
notify pgrst, 'reload schema';
