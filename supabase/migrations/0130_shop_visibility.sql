-- 0130: المحل اللي لسه ما اتراجعش ما يظهرش للعملاء ولا ياخد أوردر.
--
-- الشاشة اتصلحت في التطبيق، بس السيرفر لسه بيسرّب: سياسة القراءة على shops
-- كانت `true` لأي مستخدم مسجل، فكل صف — بما فيه المحلات pending/rejected
-- ورقم المحفظة وملاحظات المراجعة — كان مقروء من الـAPI مباشرة. وكمان
-- wa_shops و wa_shop_menu كانوا بيفلتروا is_open بس، و_order_quote مكانش
-- بيسأل عن review_status أصلاً، فأي محل مفتوح وغير مراجع كان بياخد أوردر.
--
-- اللي اتصلح هنا:
--   ١) قراءة shops: المراجع بس، أو عضو في المحل، أو الأوبس، أو عميل ليه
--      أوردر على المحل ده (عشان يفضل شايف تفاصيل أوردره).
--   ٢) wa_shops و wa_shop_menu: approved بس.
--   ٣) _order_quote: SHOP_NOT_APPROVED لو أي محل في السلة مش approved.
--
-- قوائم الأوبس (ops_shops) سايبها زي ما هي: من حقها تشوف pending، وهي أصلاً
-- بترجّع عمود review_status.

begin;

drop policy if exists shops_read on public.shops;
create policy shops_read on public.shops
    for select to authenticated
    using (
        review_status = 'approved'
        or public.is_ops()
        or exists (select 1 from public.shop_members m
                    where m.shop_id = shops.id and m.profile_id = auth.uid())
        or exists (select 1 from public.order_shops os
                    join public.orders o on o.id = os.order_id
                   where os.shop_id = shops.id and o.customer_id = auth.uid())
    );

create or replace function public.wa_shops()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_zone uuid;
    v_rows jsonb;
begin
    select id into v_zone from public.zones where is_active order by created_at limit 1;
    if v_zone is null then return '[]'::jsonb; end if;

    select coalesce(jsonb_agg(row_to_json(x) order by x.name), '[]'::jsonb)
      into v_rows
      from (
        select s.id, s.name, s.category, s.prep_minutes
          from public.shops s
         where s.zone_id = v_zone
           and s.is_open
           and s.review_status = 'approved'
         order by s.name
         limit 10
      ) x;

    return v_rows;
end $$;

create or replace function public.wa_shop_menu(p_shop uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_rows jsonb;
    v_shop jsonb;
begin
    select jsonb_build_object('id', s.id, 'name', s.name) into v_shop
      from public.shops s
     where s.id = p_shop and s.is_open and s.review_status = 'approved';
    if v_shop is null then raise exception 'SHOP_CLOSED'; end if;

    select coalesce(jsonb_agg(row_to_json(x) order by x.name), '[]'::jsonb)
      into v_rows
      from (
        select p.id, p.name, p.price_cents
          from public.products p
         where p.shop_id = p_shop and p.is_available
         order by p.name
         limit 10
      ) x;

    return jsonb_build_object('shop', v_shop, 'items', v_rows);
end $$;

create or replace function public._order_quote(
    p_shop_ids uuid[],
    p_lat double precision,
    p_lng double precision,
    p_items jsonb DEFAULT '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
    v_charge    integer;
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

notify pgrst, 'reload schema';
commit;
