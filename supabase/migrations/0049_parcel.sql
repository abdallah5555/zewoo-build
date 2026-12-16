-- 0049: نوع "وصلي" — طرد من نقطة استلام لعنوان، من غير محل ولا سلة.
begin;

alter table public.orders add column if not exists parcel_description text;
alter table public.orders add column if not exists parcel_photo_path text;
alter table public.orders add column if not exists parcel_photo_at timestamptz;
alter table public.orders add column if not exists parcel_confirmed_at timestamptz;
alter table public.orders add column if not exists parcel_refused_reason text;
alter table public.orders add column if not exists parcel_refused_at timestamptz;

create or replace function public._parcel_quote(
    p_pickup_lat double precision,
    p_pickup_lng double precision,
    p_lat        double precision,
    p_lng        double precision)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_zone   public.zones;
    v_km     numeric;
    v_charge integer;
    v_fee    integer;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if p_lat is null or p_lng is null then raise exception 'ADDRESS_REQUIRED'; end if;
    if p_pickup_lat is null or p_pickup_lng is null then raise exception 'PICKUP_LOCATION_REQUIRED'; end if;

    select z.* into v_zone
      from public.zones z
     where z.is_active and public.point_in_zone(z.id, p_lat, p_lng)
     limit 1;
    if not found then raise exception 'OUTSIDE_ZONE'; end if;

    v_km := public.haversine_km(p_pickup_lat, p_pickup_lng, p_lat, p_lng);
    v_charge := public.chargeable_km(v_zone.id, v_km);
    v_fee := public.delivery_fee_cents(v_zone.id, v_km);

    return jsonb_build_object(
        'ok', true,
        'zone_id', v_zone.id,
        'straight_km', round(v_km, 2),
        'chargeable_km', v_charge,
        'delivery_fee_cents', v_fee,
        'addon_cents', 0,
        'basket_total_cents', 0,
        'total_cents', v_fee,
        'fee_rule', jsonb_build_object(
            'kind', 'parcel',
            'addon_cents', 0,
            'base_fee_cents', v_zone.base_fee_cents,
            'per_km_cents', v_zone.per_km_cents,
            'min_fee_cents', v_zone.min_fee_cents,
            'straight_km', round(v_km, 2),
            'chargeable_km', v_charge,
            'road_factor', v_zone.road_factor));
end $$;

revoke all on function public._parcel_quote(double precision, double precision, double precision, double precision) from public;
grant execute on function public._parcel_quote(double precision, double precision, double precision, double precision) to authenticated;

create or replace function public.quote_parcel(
    p_pickup_lat double precision,
    p_pickup_lng double precision,
    p_lat        double precision,
    p_lng        double precision)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
    return public._parcel_quote(p_pickup_lat, p_pickup_lng, p_lat, p_lng);
exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

revoke all on function public.quote_parcel(double precision, double precision, double precision, double precision) from public;
grant execute on function public.quote_parcel(double precision, double precision, double precision, double precision) to authenticated;

create or replace function public.place_parcel(
    p_pickup_label   text,
    p_pickup_address text,
    p_pickup_lat     double precision,
    p_pickup_lng     double precision,
    p_description    text,
    p_address_text   text,
    p_lat            double precision,
    p_lng            double precision,
    p_notes          text default null)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_me     uuid := auth.uid();
    v_quote  jsonb;
    v_zone   public.zones;
    v_order  public.orders;
    v_code   text;
    v_tries  integer := 0;
    v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if public.my_role() <> 'customer' then raise exception 'ONLY_CUSTOMERS_CAN_ORDER'; end if;
    if p_pickup_label is null or length(btrim(p_pickup_label)) < 3 then raise exception 'PICKUP_LABEL_REQUIRED'; end if;
    if p_pickup_address is null or length(btrim(p_pickup_address)) < 5 then raise exception 'PICKUP_ADDRESS_REQUIRED'; end if;
    if p_description is null or length(btrim(p_description)) < 5 then raise exception 'DESCRIPTION_REQUIRED'; end if;
    if length(btrim(p_description)) > 300 then raise exception 'DESCRIPTION_TOO_LONG'; end if;
    if p_address_text is null or length(btrim(p_address_text)) < 5 then raise exception 'ADDRESS_REQUIRED'; end if;

    v_quote := public._parcel_quote(p_pickup_lat, p_pickup_lng, p_lat, p_lng);
    select * into v_zone from public.zones where id = (v_quote ->> 'zone_id')::uuid;

    loop
        select string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::integer, 1), '')
          into v_code from generate_series(1, 4);
        begin
            insert into public.orders (
                code, customer_id, zone_id, status, kind,
                delivery_address_text, delivery_lat, delivery_lng, delivery_notes,
                shops_count, straight_km, chargeable_km,
                delivery_fee_cents, basket_total_cents, fee_rule, payment_mode,
                parcel_description)
            values (
                v_code, v_me, v_zone.id, 'placed', 'parcel',
                btrim(p_address_text), p_lat, p_lng,
                nullif(btrim(coalesce(p_notes, '')), ''),
                1,
                (v_quote ->> 'straight_km')::numeric,
                (v_quote ->> 'chargeable_km')::integer,
                (v_quote ->> 'delivery_fee_cents')::integer,
                0,
                (v_quote -> 'fee_rule'),
                'cash',
                btrim(p_description))
            returning * into v_order;
            exit;
        exception when unique_violation then
            v_tries := v_tries + 1;
            if v_tries >= 12 then raise; end if;
        end;
    end loop;

    insert into public.order_shops (
        order_id, shop_id, position, subtotal_cents, status,
        payment_method, payment_status, wallet_number_snapshot,
        adhoc_shop_name, adhoc_shop_address, adhoc_shop_lat, adhoc_shop_lng)
    values (
        v_order.id, null, 1, 0, 'accepted',
        'cash', 'unpaid', null,
        btrim(p_pickup_label), btrim(p_pickup_address), p_pickup_lat, p_pickup_lng);

    insert into public.order_events (order_id, actor_id, actor_role, event, to_state, note)
    values (v_order.id, v_me, 'customer', 'order_placed', 'placed',
            format('parcel: %s km', (v_quote ->> 'straight_km')));

    perform public._order_advance(v_order.id);

    select * into v_order from public.orders where id = v_order.id;
    return v_order;
end $$;

revoke all on function public.place_parcel(text, text, double precision, double precision, text, text, double precision, double precision, text) from public;
grant execute on function public.place_parcel(text, text, double precision, double precision, text, text, double precision, double precision, text) to authenticated;

create or replace function public.parcel_set_photo(p_order_shop_id uuid, p_image_path text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_path  text := nullif(btrim(coalesce(p_image_path, '')), '');
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;
    if v_order.kind <> 'parcel' then raise exception 'NOT_A_PARCEL'; end if;
    if v_order.courier_id is distinct from auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.status in ('cancelled', 'failed', 'delivered') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;
    if v_shop.picked_up_at is not null then raise exception 'ALREADY_PICKED_UP'; end if;
    if v_path is null then raise exception 'PHOTO_REQUIRED'; end if;
    if split_part(v_path, '/', 1) <> v_order.id::text then raise exception 'BAD_PROOF_PATH'; end if;

    update public.orders set parcel_photo_path = v_path, parcel_photo_at = now() where id = v_order.id;
    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, note)
    values (v_order.id, v_shop.id, auth.uid(), 'courier', 'parcel_photo_added', v_path);
end $$;

revoke all on function public.parcel_set_photo(uuid, text) from public;
grant execute on function public.parcel_set_photo(uuid, text) to authenticated;

create or replace function public.parcel_confirm_match(p_order_shop_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;
    if v_order.kind <> 'parcel' then raise exception 'NOT_A_PARCEL'; end if;
    if v_order.courier_id is distinct from auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.parcel_photo_path is null then raise exception 'PHOTO_REQUIRED'; end if;
    if v_order.parcel_confirmed_at is not null then raise exception 'ALREADY_CONFIRMED'; end if;

    update public.orders set parcel_confirmed_at = now() where id = v_order.id;
    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, note)
    values (v_order.id, v_shop.id, auth.uid(), 'courier', 'parcel_matches', null);
end $$;

revoke all on function public.parcel_confirm_match(uuid) from public;
grant execute on function public.parcel_confirm_match(uuid) to authenticated;

create or replace function public.parcel_refuse(p_order_shop_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;
    if v_order.kind <> 'parcel' then raise exception 'NOT_A_PARCEL'; end if;
    if v_order.courier_id is distinct from auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_shop.picked_up_at is not null then raise exception 'ALREADY_PICKED_UP'; end if;
    if v_order.status in ('cancelled', 'failed', 'delivered') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;
    if v_reason is null or length(v_reason) < 5 then raise exception 'REASON_REQUIRED'; end if;

    update public.order_shops set status = 'rejected' where id = p_order_shop_id;
    update public.orders
       set parcel_refused_reason = v_reason,
           parcel_refused_at = now(),
           status = 'cancelled',
           closed_at = now()
     where id = v_order.id;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state, note)
    values (v_order.id, v_shop.id, auth.uid(), 'courier', 'parcel_refused', v_order.status, 'cancelled', v_reason);
end $$;

revoke all on function public.parcel_refuse(uuid, text) from public;
grant execute on function public.parcel_refuse(uuid, text) to authenticated;

create or replace function public.order_shop_pickup(p_order_shop_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_done  integer;
    v_total integer;
    v_adhoc boolean;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    if not (public.my_role() = 'ops' or v_order.courier_id = auth.uid()) then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;

    v_adhoc := (v_order.kind in ('buy_for_me', 'parcel'));

    if v_adhoc then
        if v_shop.status not in ('accepted', 'ready') then
            raise exception 'SHOP_NOT_READY_%', v_shop.status;
        end if;
    else
        if v_shop.status <> 'ready' then raise exception 'SHOP_NOT_READY_%', v_shop.status; end if;
    end if;

    if v_shop.picked_up_at is not null then raise exception 'ALREADY_PICKED_UP'; end if;

    if v_order.kind = 'parcel' then
        if v_order.parcel_photo_path is null then raise exception 'PHOTO_REQUIRED'; end if;
        if v_order.parcel_confirmed_at is null then raise exception 'MATCH_NOT_CONFIRMED'; end if;
    end if;

    if v_adhoc then
        if v_order.status not in ('assigned', 'ready', 'confirmed') then
            raise exception 'ORDER_NOT_IN_PICKUP_%', v_order.status;
        end if;
    else
        if v_order.status not in ('assigned', 'picking_up') then
            raise exception 'ORDER_NOT_IN_PICKUP_%', v_order.status;
        end if;
    end if;

    update public.order_shops set picked_up_at = now() where id = p_order_shop_id;

    if v_shop.payment_method = 'cash' and v_order.kind <> 'parcel' then
        update public.order_shops set payment_status = 'cash_paid_to_shop'
         where id = p_order_shop_id;

        insert into public.cash_ledger (order_id, order_shop_id, shop_id, courier_id, kind, amount_cents, note)
        values (v_order.id, v_shop.id, v_shop.shop_id, v_order.courier_id,
                'courier_paid_shop', v_shop.subtotal_cents,
                case when v_shop.shop_id is null
                     then format('buy for me: %s، %s',
                                 coalesce(v_shop.adhoc_shop_name, 'محل من غير حساب'),
                                 coalesce(v_shop.adhoc_shop_address, ''))
                     else null end)
        on conflict do nothing;

        update public.payments set status = 'cash_paid_to_shop'
         where order_shop_id = p_order_shop_id and method = 'cash';
    end if;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state)
    values (v_order.id, v_shop.id, auth.uid(), public.my_role(), 'shop_picked_up', 'ready', 'picked_up');

    select count(*) filter (where picked_up_at is not null), count(*)
      into v_done, v_total
      from public.order_shops where order_id = v_order.id and status <> 'dropped';

    if v_order.status in ('assigned', 'confirmed') then
        perform public.order_transition(v_order.id, 'picking_up');
    end if;
    if v_done >= v_total then
        perform public.order_transition(v_order.id, 'delivering');
    end if;
end $$;

revoke all on function public.order_shop_pickup(uuid) from public;
grant execute on function public.order_shop_pickup(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
