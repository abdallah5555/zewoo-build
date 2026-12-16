-- 0242: العميل الجديد يطلب من أول مرة.
--
-- كان في شرط في السلة بيقول «أكد رقمك علشان تقدر تعمل أول أوردر»، ومفيش أي
-- طريقة للتأكيد من التطبيق، فالعميل الجديد كان واقف خالص ومش قادر يطلب.
-- القرار: الشرط المانع يتشال، والرقم يفضل غير متأكد ويتعرض للأوبس في طابور،
-- والحد الحقيقي يبقى أوردر نشط واحد بس لحد ما الأوبس تأكد الرقم.
--
-- الحد في السيرفر مش في الواجهة: أي حد بينادي place_order من بره التطبيق
-- لازم يخضع لنفس القاعدة.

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

    -- عميل رقمه لسه ما اتأكدش: أوردر نشط واحد بس في نفس الوقت. ده مش شرط
    -- للطلب — الشرط المانع اللي كان في السلة اتشال بقراره — بس حد واحد،
    -- وبيرتفع أول ما الأوبس تأكد الرقم.
    if not coalesce((select p.number_confirmed from public.profiles p where p.id = v_me), false) then
        if exists (
            select 1 from public.orders o
             where o.customer_id = v_me
               and o.status in ('placed', 'confirmed', 'ready', 'assigned', 'picking_up', 'delivering')) then
            raise exception 'ONE_ORDER_UNTIL_VERIFIED';
        end if;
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
end $function$
;

-- طابور الأوبس: الحسابات اللي رقمها لسه ما اتأكدش، مع عدد أوردرها النشطة.
create or replace function public.ops_unverified_numbers()
returns table (profile_id uuid, full_name text, phone text, signed_up_at timestamptz, active_orders bigint, last_order_at timestamptz)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if not public.is_ops() then raise exception 'NOT_ALLOWED'; end if;
    return query
        select p.id, p.full_name, p.phone, p.created_at,
               (select count(*) from public.orders o
                 where o.customer_id = p.id
                   and o.status in ('placed', 'confirmed', 'ready', 'assigned', 'picking_up', 'delivering')),
               (select max(o.created_at) from public.orders o where o.customer_id = p.id)
          from public.profiles p
         where p.role = 'customer'
           and coalesce(p.number_confirmed, false) = false
         order by p.created_at desc
         limit 200;
end $function$;

revoke all on function public.ops_unverified_numbers() from public, anon;
grant execute on function public.ops_unverified_numbers() to authenticated;

-- البوابة الحقيقية كانت trigger على orders بيرفض أي أوردر من رقم مش متأكد
-- (CUSTOMER_NUMBER_NOT_CONFIRMED). ده اللي كان بيوقف العميل الجديد خالص،
-- والسطر اللي في السلة كان مجرد واجهة عليه. بقت حد واحد بدل منع.
create or replace function public._orders_number_gate()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.customer_id is null then
        return new;
    end if;

    -- اللي جاي من غير مستخدم (service_role، هجرة، كرون) أو من الأوبس: بيعدّي.
    if auth.uid() is null or public.is_ops() then
        return new;
    end if;

    if not exists (
        select 1 from public.profiles p
         where p.id = new.customer_id
           and p.number_confirmed
    ) then
        -- رقمه لسه ما اتأكدش: مسموح يطلب، بس أوردر نشط واحد في نفس الوقت.
        -- أول ما الأوبس تأكد الرقم، الحد بيرتفع لوحده.
        if exists (
            select 1 from public.orders o
             where o.customer_id = new.customer_id
               and o.status in ('placed', 'confirmed', 'ready', 'assigned', 'picking_up', 'delivering')
        ) then
            raise exception using
                message = 'ONE_ORDER_UNTIL_VERIFIED',
                detail  = 'الرقم لسه ما اتأكدش، فمسموح بأوردر واحد نشط في نفس الوقت. أول ما فريقنا يأكد رقمك، تقدر تعمل أكتر من أوردر.',
                hint    = 'رقمك لسه ما اتأكدش. تقدر تعمل أوردر واحد دلوقتي، وفريقنا هيتواصل معاك.';
        end if;
    end if;

    return new;
end $function$;
