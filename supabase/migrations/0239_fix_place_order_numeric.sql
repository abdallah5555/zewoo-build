-- 0239: إصلاح الطلبات المكسورة بعد 0237.
--
-- 0237 خلّت chargeable_km ترجّع numeric (تقريب نص كيلو). التلات دوال اللي
-- بتنشئ الأوردر كانت لسه بتقرا الرقم من الـquote بـ::integer، فـ5.5 بترمي
-- 22P02 invalid input syntax for type integer: "5.5" — وكل «أكّد الطلب»
-- بيرجع «في قيمة مش مظبوطة في الطلب»، ومفيش أوردر بيتعمل.
--
-- اللي بيتغيّر: (v_quote ->> 'chargeable_km')::integer ← ::numeric في
-- place_order وplace_parcel وplace_buy_for_me. العمود نفسه numeric من 0237،
-- فالأنواع بقت متسقة من الأول للآخر. الجسم نفسه منقول من pg_get_functiondef
-- حرفيًا، مفيش أي سطر تاني اتغيّر.


-- place_order: الرقم بقى numeric
CREATE OR REPLACE FUNCTION public.place_order(p_shop_ids uuid[], p_items jsonb, p_address_text text, p_lat double precision, p_lng double precision, p_notes text DEFAULT NULL::text, p_payment_mode text DEFAULT 'cash'::text, p_client_token text DEFAULT NULL::text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_me       uuid := auth.uid();
    v_quote    jsonb;
    v_zone     public.zones;
    v_shop     jsonb;
    v_os_id    uuid;
    v_order    public.orders;
    v_code     text;
    v_tries    integer := 0;
    v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_basket   integer;
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if not public.can_order() then raise exception 'ONLY_CUSTOMERS_CAN_ORDER'; end if;

    -- محل ما يطلبش من نفسه. عضو المحل (صاحب أو موظف) بيطلب من محل تاني، لكن
    -- لو حط محل من محلاته في السلة يبقى بيشتري من نفسه: فاتورة وهمية وتقييم
    -- لنفسه وفلوس بتلف وترجع. الأصناف بترجع لنفس المحل (‎_order_quote بترفض
    -- صنف مش تابع لمحل في السلة)، فالشرط على المحلات بيغطي الأصناف كمان.
    if exists (
        select 1
          from unnest(coalesce(p_shop_ids, '{}'::uuid[])) as sid
          join public.shop_members sm on sm.shop_id = sid
         where sm.profile_id = v_me) then
        raise exception 'CANNOT_ORDER_FROM_OWN_SHOP';
    end if;
    if p_payment_mode is null or p_payment_mode not in ('cash', 'wallet') then
        raise exception 'BAD_PAYMENT_MODE';
    end if;
    if p_address_text is null or length(btrim(p_address_text)) < 5 then
        raise exception 'ADDRESS_REQUIRED';
    end if;
    if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'EMPTY_BASKET'; end if;
    -- التوكن إلزامي: كل أوردر حقيقي جاي من التطبيق معاه توكن. اللي بييجي من
    -- غير توكن يبقى حد بينادي الدالة من بره التطبيق، وده اللي عمل ٢٢٦ أوردر
    -- في ليلتين.
    if p_client_token is null or length(btrim(p_client_token)) < 8 then
        raise exception 'CLIENT_TOKEN_REQUIRED';
    end if;
    if length(p_client_token) > 100 then
        raise exception 'BAD_CLIENT_TOKEN';
    end if;

    -- نفس المحاولة اتكررت (شبكة قطعت أو دوسة تانية): رجّع الأوردر اللي اتعمل
    if p_client_token is not null then
        select * into v_order from public.orders
         where customer_id = v_me and client_token = p_client_token
         limit 1;
        if found then return v_order; end if;
    end if;

    v_quote := public._order_quote(p_shop_ids, p_lat, p_lng, p_items);

    if exists (
        select 1 from jsonb_array_elements(v_quote -> 'shops') s
         where jsonb_array_length(s -> 'items') = 0) then
        raise exception 'SHOP_WITHOUT_ITEMS';
    end if;

    v_basket := (v_quote ->> 'basket_total_cents')::integer;
    select * into v_zone from public.zones where id = (v_quote ->> 'zone_id')::uuid;
    if p_payment_mode = 'cash' and v_basket > v_zone.max_cash_basket_cents then
        raise exception 'BASKET_TOO_LARGE_FOR_CASH';
    end if;

    loop
        select string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::integer, 1), '')
          into v_code
          from generate_series(1, 4);
        begin
            insert into public.orders (
                code, customer_id, zone_id, status,
                delivery_address_text, delivery_lat, delivery_lng, delivery_notes,
                shops_count, straight_km, chargeable_km,
                delivery_fee_cents, basket_total_cents, fee_rule, payment_mode, client_token)
            values (
                v_code, v_me, v_zone.id, 'placed',
                btrim(p_address_text), p_lat, p_lng,
                nullif(btrim(coalesce(p_notes, '')), ''),
                (v_quote ->> 'shops_count')::integer,
                (v_quote ->> 'straight_km')::numeric,
                (v_quote ->> 'chargeable_km')::numeric,
                (v_quote ->> 'delivery_fee_cents')::integer,
                v_basket,
                (v_quote -> 'fee_rule'),
                p_payment_mode, p_client_token)
            returning * into v_order;
            exit;
        exception when unique_violation then
            -- نفس التوكن وصل مرتين في نفس اللحظة: رجّع اللي اتسجل
            if p_client_token is not null then
                select * into v_order from public.orders
                 where customer_id = v_me and client_token = p_client_token
                 limit 1;
                if found then return v_order; end if;
            end if;
            v_tries := v_tries + 1;
            if v_tries >= 12 then raise; end if;
        end;
    end loop;

    for v_shop in select * from jsonb_array_elements(v_quote -> 'shops') loop
        insert into public.order_shops (
            order_id, shop_id, position, subtotal_cents, status,
            payment_method, payment_status, wallet_number_snapshot)
        values (
            v_order.id,
            (v_shop ->> 'shop_id')::uuid,
            (v_shop ->> 'position')::integer,
            (v_shop ->> 'subtotal_cents')::integer,
            'pending',
            p_payment_mode,
            'unpaid',
            nullif(btrim(coalesce(v_shop ->> 'wallet_number', '')), ''))
        returning id into v_os_id;

        insert into public.order_items (order_id, order_shop_id, product_id, name,
                                        unit_price_cents, quantity, note)
        select v_order.id, v_os_id,
               (i ->> 'product_id')::uuid,
               i ->> 'name',
               (i ->> 'unit_price_cents')::integer,
               (i ->> 'quantity')::integer,
               nullif(btrim(coalesce(i ->> 'note', '')), '')
          from jsonb_array_elements(v_shop -> 'items') i;

        insert into public.payments (order_id, order_shop_id, method, status, amount_cents)
        values (v_order.id, v_os_id, p_payment_mode, 'unpaid',
                (v_shop ->> 'subtotal_cents')::integer);
    end loop;

    insert into public.order_events (order_id, actor_id, actor_role, event, to_state, note)
    values (v_order.id, v_me, 'customer', 'order_placed', 'placed',
            format('%s shops, %s km', (v_quote ->> 'shops_count'), (v_quote ->> 'straight_km')));

    return v_order;
end $function$;


-- place_parcel: الرقم بقى numeric
CREATE OR REPLACE FUNCTION public.place_parcel(p_pickup_label text, p_pickup_address text, p_pickup_lat double precision, p_pickup_lng double precision, p_description text, p_address_text text, p_lat double precision, p_lng double precision, p_notes text DEFAULT NULL::text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    if not public.can_order() then raise exception 'ONLY_CUSTOMERS_CAN_ORDER'; end if;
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
                (v_quote ->> 'chargeable_km')::numeric,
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
end $function$;


-- place_buy_for_me: الرقم بقى numeric
CREATE OR REPLACE FUNCTION public.place_buy_for_me(p_shop_name text, p_shop_address text, p_shop_lat double precision, p_shop_lng double precision, p_shop_phone text, p_items jsonb, p_address_text text, p_lat double precision, p_lng double precision, p_notes text DEFAULT NULL::text, p_payment_mode text DEFAULT 'wallet'::text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    if not public.can_order() then raise exception 'ONLY_CUSTOMERS_CAN_ORDER'; end if;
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
                (v_quote ->> 'chargeable_km')::numeric,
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
end $function$;
