-- 0237: تقريب المسافة لنص كيلو بدل كيلو كامل.
--
-- قراره (١٦ ديسمبر): الكيلومتر المقرّب لفوق كان بيخلّي ١.١ كم تتحاسب ٢ كم.
-- الجديد: chargeable_km = GREATEST(1, CEIL(straight_km * 2) / 2.0) — نص كيلو.
--
-- اللي **مش** بيتغيّر: الأدنى ٢١ جنيه (min_fee_cents)، المندوب بياخد الأجرة
-- كلها، سقف الطريق ١٢ كم، ومفيش معامل طريق (١.٠٠).
--
-- الأرقام: لحد ١ كم = ٢١ · ١.٥ = ٢٤ · ٢ = ٢٧ · ٣ = ٣٣ · ٥ = ٤٥ · ٧ = ٥٧ ·
-- ١٠ = ٧٥ · ١٢ = ٨٧.
--
-- chargeable_km بيرجّع numeric بقى (كان integer)، فـorders.chargeable_km
-- بيتحوّل numeric معاه، والأربع دوال اللي بتنادي عليه بقى متغيّرها numeric
-- بدل integer — الحاجة الوحيدة اللي اتغيّرت فيهم هي نوع المتغيّر، والجسم
-- نفسه منقول من الدالة الشغالة حرفيًا (pg_get_functiondef).

-- ١) الدالة نفسها: نص كيلو. لازم DROP لأن نوع الإرجاع بيتغيّر (CREATE OR REPLACE
--    ما بيعرفش يغيّر نوع الإرجاع).
drop function if exists public.chargeable_km(uuid, numeric);

create function public.chargeable_km(p_zone_id uuid, p_straight_km numeric)
returns numeric
language sql
stable
as $function$
    -- نص كيلو: ١.١ ← ١.٥، و١.٦ ← ٢، وبحد أدنى ١. مفيش معامل طريق.
    -- round لخانة عشرية واحدة: من غيرها الرقم بيطلع 1.5000000000000000
    -- في الـjsonb وبيتعرض في الشاشة كده.
    select greatest(1::numeric, round(ceil(p_straight_km * 2) / 2.0, 1))
$function$;

comment on function public.chargeable_km(uuid, numeric) is
    'الكيلومتر المحسوب = CEIL(المسافة على الخريطة × ٢) ÷ ٢، بحد أدنى ١ (تقريب نص كيلو، قراره ١٦ ديسمبر). مفيش معامل طريق.';

-- ٢) العمود اللي بيخزّن الرقم ده لازم يشيل النص كيلو، وإلا هيتقرّب لـ٢.
alter table public.orders alter column chargeable_km type numeric using chargeable_km::numeric;

comment on column public.orders.chargeable_km is
    'المسافة المحسوبة للتوصيل بعد تقريب نص كيلو (١.٥ يعني كيلو ونص). من chargeable_km().';

-- ٣) الأربع دوال: نفس أجسامها بالحرف، المتغيّر v_charge بقى numeric.


-- _order_quote (منقول من pg_get_functiondef، v_charge numeric)
CREATE OR REPLACE FUNCTION public._order_quote(p_shop_ids uuid[], p_lat double precision, p_lng double precision, p_items jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_zone      public.zones;
    v_n         integer;
    v_distinct  integer;
    v_shop      record;
    v_item      jsonb;
    v_prod      public.products;
    v_qty       integer;
    v_by_shop   jsonb := '{}'::jsonb;
    v_items     jsonb;
    v_sub       integer;
    v_basket    integer := 0;
    v_shops     jsonb := '[]'::jsonb;
    v_km        numeric := 0;
    v_prev_lat  double precision;
    v_prev_lng  double precision;
    v_charge    numeric;
    v_fee       integer;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if p_lat is null or p_lng is null then raise exception 'ADDRESS_REQUIRED'; end if;

    v_n := coalesce(array_length(p_shop_ids, 1), 0);
    if v_n = 0 then raise exception 'NO_SHOPS'; end if;
    select count(distinct x) into v_distinct from unnest(p_shop_ids) as x;
    if v_distinct <> v_n then raise exception 'DUPLICATE_SHOP'; end if;

    -- الزون من أول محل في السلة
    select z.* into v_zone
      from public.shops s join public.zones z on z.id = s.zone_id
     where s.id = p_shop_ids[1];
    if not found then raise exception 'SHOP_NOT_FOUND'; end if;
    if not v_zone.is_active then raise exception 'ZONE_CLOSED'; end if;
    if v_n > v_zone.max_shops_per_order then
        raise exception 'TOO_MANY_SHOPS_%', v_zone.max_shops_per_order;
    end if;
    if not public.point_in_zone(v_zone.id, p_lat, p_lng) then raise exception 'OUTSIDE_ZONE'; end if;

    -- الأصناف: السعر والاسم من products
    for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
        if nullif(btrim(coalesce(v_item ->> 'product_id', '')), '') is null then
            raise exception 'BAD_ITEM';
        end if;
        select * into v_prod from public.products where id = public.try_uuid(v_item ->> 'product_id');
        if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
        if not (v_prod.shop_id = any(p_shop_ids)) then raise exception 'PRODUCT_NOT_IN_BASKET'; end if;
        if v_prod.is_available is not true then raise exception 'PRODUCT_UNAVAILABLE_%', v_prod.name; end if;

        v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
        if v_qty < 1 or v_qty > 99 then raise exception 'BAD_QUANTITY'; end if;

        v_by_shop := jsonb_set(
            v_by_shop,
            array[v_prod.shop_id::text],
            coalesce(v_by_shop -> v_prod.shop_id::text, '[]'::jsonb) || jsonb_build_array(
                jsonb_build_object(
                    'product_id', v_prod.id,
                    'name', v_prod.name,
                    'unit_price_cents', v_prod.price_cents,
                    'quantity', v_qty,
                    'line_total_cents', v_prod.price_cents * v_qty,
                    'note', nullif(btrim(coalesce(v_item ->> 'note', '')), '')
                )
            ),
            true);
    end loop;

    -- المحلات بالترتيب اللي جاي بيه، والمسافة على طول الطريق
    for v_shop in
        select s.id, s.name, s.logo_url, s.prep_minutes, s.wallet_number, s.is_open,
               s.review_status, s.zone_id, s.lat, s.lng, t.ord
          from unnest(p_shop_ids) with ordinality as t(id, ord)
          join public.shops s on s.id = t.id
         order by t.ord
    loop
        if v_shop.zone_id <> v_zone.id then raise exception 'SHOP_OUTSIDE_ZONE'; end if;
        if not public.point_in_zone(v_zone.id, v_shop.lat, v_shop.lng) then
            raise exception 'SHOP_OUTSIDE_ZONE';
        end if;
        if v_shop.is_open is not true then raise exception 'SHOP_CLOSED_%', v_shop.name; end if;
        -- محل لسه ما اتراجعش (أو اترفض) ما ياخدش أوردر، حتى لو مفتوح.
        if v_shop.review_status is distinct from 'approved' then
            raise exception 'SHOP_NOT_APPROVED_%', v_shop.name;
        end if;

        if v_prev_lat is not null then
            v_km := v_km + public.haversine_km(v_prev_lat, v_prev_lng, v_shop.lat, v_shop.lng);
        end if;
        v_prev_lat := v_shop.lat;
        v_prev_lng := v_shop.lng;

        v_items := coalesce(v_by_shop -> v_shop.id::text, '[]'::jsonb);
        select coalesce(sum((l ->> 'line_total_cents')::integer), 0)
          into v_sub
          from jsonb_array_elements(v_items) l;
        v_basket := v_basket + v_sub;

        v_shops := v_shops || jsonb_build_array(jsonb_build_object(
            'shop_id', v_shop.id,
            'position', v_shop.ord,
            'name', v_shop.name,
            'logo_url', v_shop.logo_url,
            'prep_minutes', v_shop.prep_minutes,
            'wallet_number', v_shop.wallet_number,
            'subtotal_cents', v_sub,
            'items', v_items));
    end loop;

    if jsonb_array_length(v_shops) <> v_n then raise exception 'SHOP_NOT_FOUND'; end if;

    -- آخر محل ← عنوان العميل
    v_km := v_km + public.haversine_km(v_prev_lat, v_prev_lng, p_lat, p_lng);
    v_km := round(v_km, 2);

    if v_km > v_zone.max_route_km then raise exception 'ROUTE_TOO_LONG'; end if;

    v_charge := public.chargeable_km(v_zone.id, v_km);
    v_fee    := public.delivery_fee_cents(v_zone.id, v_km);

    return jsonb_build_object(
        'zone_id', v_zone.id,
        'zone_name', v_zone.name,
        'shops', v_shops,
        'shops_count', v_n,
        'max_shops_per_order', v_zone.max_shops_per_order,
        'max_cash_basket_cents', v_zone.max_cash_basket_cents,
        'straight_km', v_km,
        'max_route_km', v_zone.max_route_km,
        'chargeable_km', v_charge,
        'delivery_fee_cents', v_fee,
        'basket_total_cents', v_basket,
        'total_cents', v_basket + v_fee,
        'fee_rule', jsonb_build_object(
            'base_fee_cents', v_zone.base_fee_cents,
            'per_km_cents', v_zone.per_km_cents,
            'min_fee_cents', v_zone.min_fee_cents,
            'road_factor', v_zone.road_factor,
            'chargeable_km', v_charge,
            'straight_km', v_km));
end $function$;


-- _recompute_order_fee (منقول من pg_get_functiondef، v_charge numeric)
CREATE OR REPLACE FUNCTION public._recompute_order_fee(p_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order    public.orders;
    v_zone     public.zones;
    v_n        integer;
    v_basket   integer;
    v_km       numeric := 0;
    v_prev_lat double precision;
    v_prev_lng double precision;
    v_charge   numeric;
    v_fee      integer;
    v_row      record;
    v_earn     integer;
    v_earn_st  text;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then return; end if;
    select * into v_zone from public.zones where id = v_order.zone_id;
    if not found then return; end if;

    select count(*), coalesce(sum(subtotal_cents), 0)
      into v_n, v_basket
      from public.order_shops
     where order_id = p_order_id
       and status not in ('dropped', 'rejected');

    -- مفيش محل فاضل: الطلب ما يقدرش يكمل
    if v_n = 0 then
        if v_order.status not in ('delivered', 'cancelled', 'failed') then
            perform public._system_cancel_order(p_order_id, 'no shops left in the basket');
        end if;
        return;
    end if;

    -- نفس حساب _order_quote: من محل لمحل بالترتيب، وآخر محل ← عنوان العميل
    for v_row in
        select s.lat, s.lng
          from public.order_shops os
          join public.shops s on s.id = os.shop_id
         where os.order_id = p_order_id
           and os.status not in ('dropped', 'rejected')
         order by os.position
    loop
        if v_prev_lat is not null then
            v_km := v_km + public.haversine_km(v_prev_lat, v_prev_lng, v_row.lat, v_row.lng);
        end if;
        v_prev_lat := v_row.lat;
        v_prev_lng := v_row.lng;
    end loop;

    v_km := v_km + public.haversine_km(v_prev_lat, v_prev_lng,
                                       v_order.delivery_lat, v_order.delivery_lng);
    v_km := round(v_km, 2);
    if v_km > v_zone.max_route_km then
        v_km := v_zone.max_route_km;
    end if;

    v_charge := public.chargeable_km(v_zone.id, v_km);
    v_fee    := public.delivery_fee_cents(v_zone.id, v_km);

    -- الأجرة اللي اتسجلت للمندوب على الأوردر ده (لو موجودة). الرقم المسجل
    -- ميتغيّرش تحت رجله وهو متسوّى، ولو لسه مفتوح بيتعدّل مع الأوردر.
    select l.amount_cents, l.status
      into v_earn, v_earn_st
      from public.cash_ledger l
     where l.order_id = p_order_id
       and l.kind = 'courier_delivery_earning'
     limit 1;

    if found and v_earn <> v_fee then
        if v_earn_st = 'settled' then
            -- الرسالة كود نضيف عشان الشاشة تعرف تترجمه، والأرقام في التفاصيل.
            raise exception using
                message = 'DELIVERY_FEE_LOCKED',
                detail  = format('recorded=%s new=%s', v_earn, v_fee);
        end if;
        update public.cash_ledger
           set amount_cents = v_fee
         where order_id = p_order_id
           and kind = 'courier_delivery_earning'
           and status <> 'settled';
        insert into public.order_events (order_id, actor_id, actor_role, event, note)
        values (p_order_id, auth.uid(), 'system', 'earning_followed_fee',
                format('courier earning %s -> %s (not settled yet)', v_earn, v_fee));
    end if;

    update public.orders
       set shops_count        = v_n,
           straight_km        = v_km,
           chargeable_km      = v_charge,
           delivery_fee_cents = v_fee,
           basket_total_cents = v_basket,
           fee_rule           = coalesce(fee_rule, '{}'::jsonb) || jsonb_build_object(
                                    'base_fee_cents', v_zone.base_fee_cents,
                                    'per_km_cents', v_zone.per_km_cents,
                                    'min_fee_cents', v_zone.min_fee_cents,
                                    'road_factor', v_zone.road_factor,
                                    'chargeable_km', v_charge,
                                    'straight_km', v_km,
                                    'recomputed_at', now()),
           updated_at         = now()
     where id = p_order_id;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'system', 'fee_recomputed',
            format('shops=%s basket=%s fee=%s', v_n, v_basket, v_fee));
end $function$;


-- _parcel_quote (منقول من pg_get_functiondef، v_charge numeric)
CREATE OR REPLACE FUNCTION public._parcel_quote(p_pickup_lat double precision, p_pickup_lng double precision, p_lat double precision, p_lng double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_zone   public.zones;
    v_km     numeric;
    v_charge numeric;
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
end $function$;


-- _buy_for_me_quote (منقول من pg_get_functiondef، v_charge numeric)
CREATE OR REPLACE FUNCTION public._buy_for_me_quote(p_shop_lat double precision, p_shop_lng double precision, p_lat double precision, p_lng double precision, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_zone    public.zones;
    v_item    jsonb;
    v_qty     integer;
    v_price   integer;
    v_name    text;
    v_items   jsonb := '[]'::jsonb;
    v_basket  integer := 0;
    v_km      numeric;
    v_charge  numeric;
    v_fee     integer;
    v_addon   integer := public.buy_for_me_addon_cents();
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if p_lat is null or p_lng is null then raise exception 'ADDRESS_REQUIRED'; end if;
    if p_shop_lat is null or p_shop_lng is null then raise exception 'SHOP_LOCATION_REQUIRED'; end if;

    select z.* into v_zone
      from public.zones z
     where z.is_active and public.point_in_zone(z.id, p_lat, p_lng)
     limit 1;
    if not found then raise exception 'OUTSIDE_ZONE'; end if;

    if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'EMPTY_BASKET'; end if;

    for v_item in select * from jsonb_array_elements(p_items) loop
        v_name := nullif(btrim(coalesce(v_item ->> 'name', '')), '');
        if v_name is null or length(v_name) < 2 then raise exception 'ITEM_NAME_REQUIRED'; end if;
        v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
        if v_qty < 1 or v_qty > 99 then raise exception 'BAD_QUANTITY'; end if;
        v_price := coalesce((v_item ->> 'unit_price_cents')::integer, -1);
        if v_price < 0 or v_price > 1000000 then raise exception 'BAD_ITEM_PRICE'; end if;

        v_basket := v_basket + v_price * v_qty;
        v_items := v_items || jsonb_build_array(jsonb_build_object(
            'name', v_name,
            'unit_price_cents', v_price,
            'quantity', v_qty,
            'line_total_cents', v_price * v_qty,
            'note', nullif(btrim(coalesce(v_item ->> 'note', '')), '')));
    end loop;

    v_km := public.haversine_km(p_shop_lat, p_shop_lng, p_lat, p_lng);
    v_charge := public.chargeable_km(v_zone.id, v_km);
    v_fee := public.delivery_fee_cents(v_zone.id, v_km) + v_addon;

    return jsonb_build_object(
        'ok', true,
        'zone_id', v_zone.id,
        'straight_km', round(v_km, 2),
        'chargeable_km', v_charge,
        'delivery_fee_cents', v_fee,
        'addon_cents', v_addon,
        'basket_total_cents', v_basket,
        'total_cents', v_basket + v_fee,
        'items', v_items,
        'fee_rule', jsonb_build_object(
            'kind', 'buy_for_me',
            'addon_cents', v_addon,
            'base_fee_cents', v_zone.base_fee_cents,
            'per_km_cents', v_zone.per_km_cents,
            'min_fee_cents', v_zone.min_fee_cents,
            'straight_km', round(v_km, 2),
            'chargeable_km', v_charge,
            'road_factor', v_zone.road_factor));
end $function$;
