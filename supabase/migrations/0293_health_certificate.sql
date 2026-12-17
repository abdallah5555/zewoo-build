-- 0293 — الشهادة الصحية لمطبخ البيت (بند ١ في «من البيت»)
-- قاعدة عبدالله (١٤ ديسمبر ٠٢:٢٨): الشهادة الصحية مطلوبة. لو معاها ترفعها، ولو لأ
-- بتاخد مهلة شهرين من الموافقة على الحساب. بعد المهلة: ما تستقبلش أوردرات جديدة
-- لحد ما ترفعها — صفحتها تفضل ظاهرة ومفتوحة، وأوردراتها الشغالة تكمّل عادي.
-- إضافي بالكامل: عمود جديد + دوال قراية + حارس واحد في الاقتباس.

begin;

-- ١) عمود المهلة. null = لسه ما اتوافقش على الحساب (أو مش مطبخ بيتي).
alter table public.shops add column if not exists health_grace_ends_on date;

-- ٢) اللي متوافق عليه قبل النهاردة ما يتوقفش بكرة: مهلة كاملة من يوم الهجرة.
update public.shops
   set health_grace_ends_on = (current_date + interval '2 months')::date
 where seller_kind = 'home_kitchen'
   and review_status = 'approved'
   and health_grace_ends_on is null;

-- ٣) المهلة بتتحدد وقت الموافقة، مرة واحدة، وما بتتمدّدش لوحدها.
create or replace function public._shops_health_grace()
returns trigger
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $function$
begin
    if new.seller_kind = 'home_kitchen'
       and new.review_status = 'approved'
       and new.health_grace_ends_on is null then
        new.health_grace_ends_on := (current_date + interval '2 months')::date;
    end if;
    return new;
end
$function$;

drop trigger if exists shops_health_grace on public.shops;
create trigger shops_health_grace
    before insert or update on public.shops
    for each row execute function public._shops_health_grace();

-- ٤) الحالة كلها في مكان واحد: الشهادة موجودة؟ المهلة انتهت؟ بياخد أوردرات؟
create or replace function public.shop_health_certificate(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public', 'pg_temp'
as $function$
declare
    v_shop    public.shops;
    v_status  text;
    v_path    text;
    v_days    integer;
    v_expired boolean;
    v_has     boolean;
    v_warn    boolean;
begin
    if p_shop_id is null then
        return jsonb_build_object('required', false, 'has_certificate', false,
                                  'accepts_orders', true, 'expired', false);
    end if;

    select * into v_shop from public.shops where id = p_shop_id;
    if v_shop.id is null then
        return jsonb_build_object('required', false, 'has_certificate', false,
                                  'accepts_orders', true, 'expired', false);
    end if;

    if coalesce(v_shop.seller_kind, '') <> 'home_kitchen' then
        return jsonb_build_object('required', false, 'has_certificate', false,
                                  'accepts_orders', true, 'expired', false,
                                  'grace_ends_on', null, 'days_left', null,
                                  'certificate_status', null, 'warning', false);
    end if;

    -- الشهادة على أي حد من أعضاء المحل، وأي صف مرفوع فعلاً (مش 'declined').
    select d.review_status, d.storage_path
      into v_status, v_path
      from public.documents d
      join public.shop_members m on m.profile_id = d.profile_id
     where m.shop_id = p_shop_id
       and d.kind = 'health_certificate'
       and d.storage_path is not null
     order by d.uploaded_at desc
     limit 1;

    v_has     := v_status is not null;
    v_days    := case when v_shop.health_grace_ends_on is null then null
                      else v_shop.health_grace_ends_on - current_date end;
    v_expired := v_shop.health_grace_ends_on is not null
                 and current_date > v_shop.health_grace_ends_on;
    v_warn    := v_days is not null and v_days >= 0 and v_days <= 14 and not v_has;

    return jsonb_build_object(
        'required', true,
        'has_certificate', v_has,
        'certificate_status', v_status,
        'grace_ends_on', v_shop.health_grace_ends_on,
        'days_left', v_days,
        'expired', v_expired,
        'warning', v_warn,
        -- الإيقاف بيمنع أوردرات جديدة بس. الصفحة وأوردراتها الشغالة ما بيتأثروش.
        'accepts_orders', not (v_expired and not v_has)
    );
end
$function$;

-- ٥) الحارس في الاقتباس: أي أوردر جديد على مطبخ بيتي انتهت مهلته وما رفعش شهادة
--    بيترفض قبل ما الأوردر يتكوّن. الاقتباس نفسه (quote_order) بيوريه السبب بدري.
create or replace function public._order_quote(p_shop_ids uuid[], p_lat double precision, p_lng double precision, p_items jsonb DEFAULT '[]'::jsonb)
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
        -- مطبخ بيتي انتهت مهلة الشهادة الصحية: أوردرات جديدة لأ، والباقي زي ما هو.
        if not coalesce((public.shop_health_certificate(v_shop.id) ->> 'accepts_orders')::boolean, true) then
            raise exception 'SHOP_HEALTH_CERT_REQUIRED_%', v_shop.name;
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

-- ٦) اسم المستند بالعربي.
create or replace function public._doc_label_ar(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
    select case p_kind
        when 'owner_id'               then 'بطاقة صاحب المحل'
        when 'shop_permit'            then 'رخصة المحل'
        when 'shopfront'              then 'واجهة المحل'
        when 'health_certificate'     then 'الشهادة الصحية'
        when 'national_id_front'      then 'البطاقة (الوش)'
        when 'national_id_back'       then 'البطاقة (الضهر)'
        when 'driving_licence_front'  then 'رخصة القيادة (الوش)'
        when 'driving_licence_back'   then 'رخصة القيادة (الضهر)'
        when 'driving_licence'        then 'رخصة القيادة'
        when 'motorcycle_licence_front' then 'رخصة الموتوسيكل (الوش)'
        when 'motorcycle_licence_back'  then 'رخصة الموتوسيكل (الضهر)'
        when 'motorcycle_licence'     then 'رخصة الموتوسيكل'
        when 'bike_plate'             then 'لوحة الموتوسيكل'
        when 'bike_front'             then 'الموتوسيكل من قدام'
        when 'bike_back'              then 'الموتوسيكل من ورا'
        when 'bike_right'             then 'الموتوسيكل من اليمين'
        when 'bike_left'              then 'الموتوسيكل من الشمال'
        when 'personal_photo'         then 'صورة شخصية'
        else p_kind
    end
$function$;

commit;
