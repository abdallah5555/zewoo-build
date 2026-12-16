-- أوردر "هاتلي": العميل بيطلب من محل مالوش حساب في التطبيق، والمندوب هو اللي
-- بيشتري. المحل هنا وصف من العميل (اسم وعنوان ورقم وتحديد مكان)، مش صف في
-- جدول المحلات، فـorder_shops.shop_id بقى يقدر يبقى فاضي.
-- فوق أجرة التوصيل فيه ١٥ جنيه خدمة شراء، بتتحسب جوه الرسوم نفسها عشان
-- المندوب ياخدها مع أجرة التوصيل، وفاتورة العميل بتفصّلها من fee_rule.

begin;

-- ١. نوع الأوردر
alter table public.orders add column if not exists kind text not null default 'shop';
alter table public.orders drop constraint if exists orders_kind_check;
alter table public.orders add constraint orders_kind_check
    check (kind in ('shop', 'buy_for_me', 'parcel'));

-- ٢. محل من غير حساب
alter table public.order_shops alter column shop_id drop not null;
alter table public.order_shops add column if not exists adhoc_shop_name text;
alter table public.order_shops add column if not exists adhoc_shop_address text;
alter table public.order_shops add column if not exists adhoc_shop_phone text;
alter table public.order_shops add column if not exists adhoc_shop_lat double precision;
alter table public.order_shops add column if not exists adhoc_shop_lng double precision;

-- ٣. خدمة الشراء
create or replace function public.buy_for_me_addon_cents()
returns integer
language sql immutable
as $$ select 1500 $$;

-- ٤. عرض السعر: نفس حسبة التوصيل، بس الطريق من المحل للعميل، وفوقها الخدمة
create or replace function public._buy_for_me_quote(
    p_shop_lat double precision,
    p_shop_lng double precision,
    p_lat      double precision,
    p_lng      double precision,
    p_items    jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_zone    public.zones;
    v_item    jsonb;
    v_qty     integer;
    v_price   integer;
    v_name    text;
    v_items   jsonb := '[]'::jsonb;
    v_basket  integer := 0;
    v_km      numeric;
    v_charge  integer;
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
end $$;

revoke all on function public._buy_for_me_quote(double precision, double precision, double precision, double precision, jsonb) from public;
grant execute on function public._buy_for_me_quote(double precision, double precision, double precision, double precision, jsonb) to authenticated;

-- ٥. عرض السعر للشاشة: بيرجع خطأ مفهوم بدل ما يرمي
create or replace function public.quote_buy_for_me(
    p_shop_lat double precision,
    p_shop_lng double precision,
    p_lat      double precision,
    p_lng      double precision,
    p_items    jsonb default '[]'::jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
    return public._buy_for_me_quote(p_shop_lat, p_shop_lng, p_lat, p_lng, p_items);
exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

revoke all on function public.quote_buy_for_me(double precision, double precision, double precision, double precision, jsonb) from public;
grant execute on function public.quote_buy_for_me(double precision, double precision, double precision, double precision, jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;
