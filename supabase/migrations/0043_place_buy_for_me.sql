-- 0043: إنشاء أوردر "هاتلي" — العميل بيوصف المحل، والمندوب بيشتري.
begin;
create or replace function public.place_buy_for_me(
    p_shop_name      text,
    p_shop_address   text,
    p_shop_lat       double precision,
    p_shop_lng       double precision,
    p_shop_phone     text,
    p_items          jsonb,
    p_address_text   text,
    p_lat            double precision,
    p_lng            double precision,
    p_notes          text default null,
    p_payment_mode   text default 'wallet')
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_me     uuid := auth.uid();
    v_quote  jsonb;
    v_zone   public.zones;
    v_order  public.orders;
    v_os_id  uuid;
    v_code   text;
    v_tries  integer := 0;
    v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_basket integer;
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if public.my_role() <> 'customer' then raise exception 'ONLY_CUSTOMERS_CAN_ORDER'; end if;
    if p_payment_mode is null or p_payment_mode not in ('cash', 'wallet') then
        raise exception 'BAD_PAYMENT_MODE';
    end if;
    if p_shop_name is null or length(btrim(p_shop_name)) < 3 then raise exception 'SHOP_NAME_REQUIRED'; end if;
    if p_shop_address is null or length(btrim(p_shop_address)) < 5 then raise exception 'SHOP_ADDRESS_REQUIRED'; end if;
    if p_address_text is null or length(btrim(p_address_text)) < 5 then raise exception 'ADDRESS_REQUIRED'; end if;

    v_quote := public._buy_for_me_quote(p_shop_lat, p_shop_lng, p_lat, p_lng, p_items);
    v_basket := (v_quote ->> 'basket_total_cents')::integer;
    select * into v_zone from public.zones where id = (v_quote ->> 'zone_id')::uuid;
    if p_payment_mode = 'cash' and v_basket > v_zone.max_cash_basket_cents then
        raise exception 'BASKET_TOO_LARGE_FOR_CASH';
    end if;

    loop
        select string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::integer, 1), '')
          into v_code from generate_series(1, 4);
        begin
            insert into public.orders (
                code, customer_id, zone_id, status, kind,
                delivery_address_text, delivery_lat, delivery_lng, delivery_notes,
                shops_count, straight_km, chargeable_km,
                delivery_fee_cents, basket_total_cents, fee_rule, payment_mode)
            values (
                v_code, v_me, v_zone.id, 'placed', 'buy_for_me',
                btrim(p_address_text), p_lat, p_lng,
                nullif(btrim(coalesce(p_notes, '')), ''),
                1,
                (v_quote ->> 'straight_km')::numeric,
                (v_quote ->> 'chargeable_km')::integer,
                (v_quote ->> 'delivery_fee_cents')::integer,
                v_basket,
                (v_quote -> 'fee_rule'),
                p_payment_mode)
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
        adhoc_shop_name, adhoc_shop_address, adhoc_shop_phone, adhoc_shop_lat, adhoc_shop_lng)
    values (
        v_order.id, null, 1, v_basket, 'accepted',
        p_payment_mode, 'unpaid', null,
        btrim(p_shop_name), btrim(p_shop_address),
        nullif(btrim(coalesce(p_shop_phone, '')), ''), p_shop_lat, p_shop_lng)
    returning id into v_os_id;

    insert into public.order_items (order_id, order_shop_id, product_id, name,
                                    unit_price_cents, quantity, note)
    select v_order.id, v_os_id, null,
           i ->> 'name', (i ->> 'unit_price_cents')::integer,
           (i ->> 'quantity')::integer, i ->> 'note'
      from jsonb_array_elements(v_quote -> 'items') i;

    insert into public.payments (order_id, order_shop_id, method, status, amount_cents)
    values (v_order.id, v_os_id, p_payment_mode, 'unpaid', v_basket);

    insert into public.order_events (order_id, actor_id, actor_role, event, to_state, note)
    values (v_order.id, v_me, 'customer', 'order_placed', 'placed',
            format('buy for me from %s, %s km, addon %s', btrim(p_shop_name),
                   (v_quote ->> 'straight_km'), (v_quote ->> 'addon_cents')));

    -- مفيش محل بيقبل أو بيجهّز، فالأوردر بيستقر على confirmed والمندوب بياخده
    perform public._order_advance(v_order.id);

    select * into v_order from public.orders where id = v_order.id;
    return v_order;
end $$;

revoke all on function public.place_buy_for_me(text, text, double precision, double precision, text, jsonb, text, double precision, double precision, text, text) from public;
grant execute on function public.place_buy_for_me(text, text, double precision, double precision, text, jsonb, text, double precision, double precision, text, text) to authenticated;
notify pgrst, 'reload schema';
commit;
