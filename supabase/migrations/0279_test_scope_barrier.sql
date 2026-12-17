-- 0279: حاجز النطاق بين الحسابات التجريبية والحقيقية.
-- الكشف: ٤٨ أوردر من عملاء تجريبيين وصلوا محلات حقيقية (كلها من التطبيق، مش من
-- سكربت الحمل — السكربت بيطلب من محلات اختبار بس). ومندوب تجريبي دفع كاش لمحل
-- حقيقي في #YTLQ. الحاجز هنا على السيرفر: طلب + عرض للمندوبين + قبول المندوب.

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

    -- حاجز النطاق: عميل تجريبي ما يطلبش من محل حقيقي. المحل بيطبخ ويجهّز
    -- بفلوس، والعميل وهمي فمحدش بيدفع. وكمان محل تجريبي ما يتطلبش منه كعميل
    -- حقيقي، عشان أرقام المحل الحقيقي ما تختلطش باختبار.
    if coalesce((select p.is_test from public.profiles p where p.id = v_me), false) then
        if exists (select 1 from unnest(coalesce(p_shop_ids, '{}'::uuid[])) sid
                     join public.shops s on s.id = sid
                    where not s.is_test) then
            raise exception 'TEST_CUSTOMER_REAL_SHOP';
        end if;
    end if;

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

CREATE OR REPLACE FUNCTION public.courier_basket_feed()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_approved boolean;
    v_lat      double precision;
    v_lng      double precision;
    v_seen     timestamptz;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select (review_status = 'approved' and not is_suspended) into v_approved
      from public.couriers where profile_id = auth.uid();
    if coalesce(v_approved, false) is not true then return '[]'::jsonb; end if;

    perform public.dispatch_sweep(4);

    select cl.lat, cl.lng, cl.seen_at into v_lat, v_lng, v_seen
      from public.courier_locations cl
     where cl.courier_id = auth.uid();
    if v_seen is null or v_seen < now() - interval '5 minutes' then
        v_lat := null;
        v_lng := null;
    end if;

    return coalesce((
        select jsonb_agg(public.courier_basket(o.id) order by o.needs_help desc, o.placed_at)
          from public.orders o
          left join lateral (select pt.lat, pt.lng from public._order_point(o.id) pt) p on true
         where public.courier_order_claimable(o.id)
           and coalesce((select p.is_test from public.profiles p where p.id = o.customer_id), false)
               = coalesce((select p.is_test from public.profiles p where p.id = auth.uid()), false)
           and not exists (select 1 from public.order_offers f
                            where f.order_id = o.id
                              and f.courier_id = auth.uid()
                              and f.response = 'rejected')
           and (
                 o.needs_help
                 or v_lat is null
                 or v_lng is null
                 or p.lat is null
                 or p.lng is null
                 or public.earth_distance(public.ll_to_earth(v_lat, v_lng),
                                          public.ll_to_earth(p.lat, p.lng)) <= 15000
               )
    ), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.courier_claim_basket(p_order_id uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order   public.orders;
    v_zone    public.zones;
    v_cap     integer;
    v_stops   integer;
    v_baskets integer;
    v_cash    integer;
    v_holding integer;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if v_order.customer_id = auth.uid() then
        raise exception 'CANNOT_TAKE_YOUR_OWN_ORDER';
    end if;
    if v_order.courier_id is not null then raise exception 'ORDER_ALREADY_TAKEN'; end if;
    -- مندوب تجريبي ما ياخدش أوردر عميل حقيقي، ومندوب حقيقي ما ياخدش أوردر تجريبي.
    if coalesce((select p.is_test from public.profiles p where p.id = v_order.customer_id), false)
       is distinct from coalesce((select p.is_test from public.profiles p where p.id = auth.uid()), false) then
        raise exception 'TEST_SCOPE_MISMATCH';
    end if;
    if exists (select 1 from public.order_offers f
                where f.order_id = p_order_id
                  and f.courier_id = auth.uid()
                  and f.response = 'rejected') then
        raise exception 'ALREADY_REJECTED_BY_YOU';
    end if;
    if v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_OPEN_%', v_order.status;
    end if;

    if not public.courier_order_claimable(p_order_id) then
        raise exception 'ORDER_NOT_READY_YET';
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

    -- سقف الماسك: أوردرات المحل خلّصها والمندوب لسه ما استلمهاش. الأوردر اللي
    -- المحل لسه بيجهّزه مش بياخد مكان، عشان المندوب المستني يقدر ياخد رحلة تانية
    -- زي ما الشخص طلب.
    select count(*) into v_holding
      from public.orders o
     where o.courier_id = auth.uid()
       and o.status in ('assigned', 'ready')
       and not exists (select 1 from public.order_shops os
                        where os.order_id = o.id and os.picked_up_at is not null);
    if v_holding >= 2 then
        raise exception 'HOLDING_LIMIT_REACHED holding=%', v_holding;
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

    if v_order.status = 'ready' then
        update public.orders set status = 'assigned', updated_at = now()
         where id = p_order_id and status = 'ready';
        insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state)
        values (p_order_id, auth.uid(), 'courier', 'order_assigned', 'ready', 'assigned');
    end if;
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

    select * into v_order from public.orders where id = p_order_id;

    if v_order.status <> 'assigned' then
        perform public._notify('status', p_order_id, 'assigned');
    end if;
    return v_order;
end $function$

