-- 0135: place_order بترفض أوردر من غير client_token.
--
-- في ليلتين اتكتب ٢٢٦ أوردر في دفعتين ٣٩، وكلهم client_token فاضي. التطبيق
-- دايماً بيبعت توكن (orders.ts بيمرره)، فالتوكن الفاضي معناه إن حد بينادي
-- الدالة من بره التطبيق. الشرط بقى إلزامي، فالسكربتات اللي بتكتب أوردر
-- مباشرة بقت تاخد CLIENT_TOKEN_REQUIRED.
--
-- المسار الشرعي الوحيد اللي كان بينادي من غير توكن هو واتساب (wa_confirm)،
-- فبقى يبعت توكن خاص بيه بدل ما يتكسر.
--
-- place_buy_for_me و place_parcel مالهمش باراميتر توكن أصلاً، فمفيش حاجة
-- اتغيرت فيهم؛ التطبيق هو اللي بيناديهم.

begin;

create or replace function public.place_order(
    p_shop_ids uuid[],
    p_items jsonb,
    p_address_text text,
    p_lat double precision,
    p_lng double precision,
    p_notes text default null,
    p_payment_mode text default 'cash'::text,
    p_client_token text default null::text)
returns public.orders
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
                (v_quote ->> 'chargeable_km')::integer,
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

create or replace function public.wa_confirm(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_s     public.whatsapp_sessions;
    v_shop  public.shops;
    v_order public.orders;
    v_lat   double precision;
    v_lng   double precision;
begin
    select * into v_s from public.whatsapp_sessions where wa_phone = v_phone;
    if v_s.wa_phone is null then raise exception 'NO_SESSION'; end if;
    if jsonb_array_length(v_s.cart) = 0 then raise exception 'EMPTY_CART'; end if;
    if v_s.shop_id is null then raise exception 'NO_SHOP'; end if;

    select * into v_shop from public.shops where id = v_s.shop_id;

    -- العنوان المكتوب مالوش نقطة، فالنقطة بتبقى على المحل والكلام المكتوب بيروح للمندوب.
    v_lat := coalesce(v_s.lat, v_shop.lat);
    v_lng := coalesce(v_s.lng, v_shop.lng);

    perform set_config('request.jwt.claims',
        jsonb_build_object('sub', v_s.profile_id, 'role', 'authenticated')::text, true);

    select * into v_order from public.place_order(
        array[v_s.shop_id],
        v_s.cart,
        coalesce(v_s.address_text, 'موقع على واتساب'),
        v_lat,
        v_lng,
        case when v_s.address_text is not null and v_s.lat is null
             then 'عنوان مكتوب على واتساب: ' || v_s.address_text else 'أوردر من واتساب' end,
        'cash',
        'wa-' || v_s.profile_id::text);

    update public.orders set source = 'whatsapp' where id = v_order.id;

    update public.whatsapp_sessions
       set cart = '[]'::jsonb, step = 'done', last_order_id = v_order.id, updated_at = now()
     where wa_phone = v_phone;

    return jsonb_build_object('order_id', v_order.id, 'code', v_order.code,
                              'total_cents', v_order.total_cents, 'status', v_order.status);
end $function$;

notify pgrst, 'reload schema';
commit;
