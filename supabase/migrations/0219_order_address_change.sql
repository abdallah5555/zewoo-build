-- 0219: العنوان بيتغيّر قبل الاستلام، والأجرة بتتحرك معاه.
--
-- القرار: لو العميل عدّل عنوان التوصيل قبل ما المندوب يستلم، الأجرة بتتحسب
-- تاني على العنوان الجديد. مش بنسيب الرقم القديم على عنوان جديد، ومش بنلغي
-- الأوردر ونخلي العميل يعيده من الأول.
--
-- الحد: قبل الاستلام بس. بعد ما المندوب يستلم، العنوان مقفول:
--   * هو ماشي على العنوان اللي في إيده، وتغييره في نص الطريق معناه رحلة تانية.
--   * والأجرة اللي في إيده مبنخدهاش منه وهو في السكة (نفس قاعدة
--     DELIVERY_FEE_LOCKED اللي في _recompute_order_fee).
--
-- حساب الأجرة نفسه مش مكتوب هنا من الأول: بنستخدم _recompute_order_fee زي ما
-- هي، فمفيش نسخة تانية من الحساب تفرق عنها. المعاينة بس (quote_) هي اللي
-- بتحسب من غير ما تكتب، وفحص ٢٤ بيتأكد إن المعاينة = اللي بيتحصّل فعلاً.

-- ── المعاينة: الرقم اللي هيبقى على العنوان الجديد، من غير أي كتابة ─────────
create or replace function public.quote_order_address_change(
    p_order_id uuid,
    p_lat double precision,
    p_lng double precision
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_order  public.orders;
    v_zone   public.zones;
    v_km     numeric := 0;
    v_prev_lat double precision;
    v_prev_lng double precision;
    v_row    record;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id is distinct from auth.uid() and not public.is_ops() then
        raise exception 'NOT_YOUR_ORDER';
    end if;
    if p_lat is null or p_lng is null then raise exception 'ADDRESS_POINT_REQUIRED'; end if;

    select * into v_zone from public.zones where id = v_order.zone_id;
    if not found then raise exception 'ZONE_NOT_FOUND'; end if;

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

    if v_prev_lat is null then raise exception 'NO_SHOPS_IN_ORDER'; end if;

    v_km := round(v_km + public.haversine_km(v_prev_lat, v_prev_lng, p_lat, p_lng), 2);
    if v_km > v_zone.max_route_km then v_km := v_zone.max_route_km; end if;

    return jsonb_build_object(
        'delivery_fee_cents', public.delivery_fee_cents(v_zone.id, v_km),
        'current_fee_cents',  v_order.delivery_fee_cents,
        'chargeable_km',      public.chargeable_km(v_zone.id, v_km),
        'straight_km',        v_km,
        'capped',             v_km >= v_zone.max_route_km);
end $function$;

revoke all on function public.quote_order_address_change(uuid, double precision, double precision) from public;
revoke all on function public.quote_order_address_change(uuid, double precision, double precision) from anon;
grant execute on function public.quote_order_address_change(uuid, double precision, double precision) to authenticated;

-- ── التغيير نفسه ───────────────────────────────────────────────────────────
create or replace function public.customer_set_order_address(
    p_order_id uuid,
    p_address_text text,
    p_lat double precision,
    p_lng double precision
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_order    public.orders;
    v_old_fee  integer;
    v_old_text text;
    v_new_fee  integer;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id is distinct from auth.uid() then
        raise exception 'NOT_YOUR_ORDER';
    end if;

    if coalesce(btrim(p_address_text), '') = '' then
        raise exception 'ADDRESS_TEXT_REQUIRED';
    end if;
    if p_lat is null or p_lng is null then
        raise exception 'ADDRESS_POINT_REQUIRED';
    end if;

    -- قبل الاستلام بس.
    if v_order.status not in ('placed', 'confirmed') then
        raise exception 'ADDRESS_LOCKED_AFTER_PICKUP';
    end if;
    -- حزام تاني: لو الأجرة اتسجلت للمندوب أو اتقبضت، العنوان مقفول.
    if exists (select 1 from public.cash_ledger l
                where l.order_id = p_order_id
                  and l.kind in ('courier_collected_delivery', 'courier_delivery_earning')) then
        raise exception 'ADDRESS_LOCKED_AFTER_PICKUP';
    end if;

    v_old_fee  := v_order.delivery_fee_cents;
    v_old_text := v_order.delivery_address_text;

    update public.orders
       set delivery_address_text = btrim(p_address_text),
           delivery_lat          = p_lat,
           delivery_lng          = p_lng,
           updated_at            = now()
     where id = p_order_id;

    -- نفس الحساب المستخدم في أي إعادة حساب تانية.
    perform public._recompute_order_fee(p_order_id);

    select delivery_fee_cents into v_new_fee from public.orders where id = p_order_id;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'customer', 'address_changed',
            format('address %s -> %s · fee %s -> %s',
                   coalesce(v_old_text, '-'), btrim(p_address_text), v_old_fee, v_new_fee));

    return jsonb_build_object(
        'delivery_fee_cents', v_new_fee,
        'previous_fee_cents', v_old_fee,
        'changed',            v_new_fee is distinct from v_old_fee
                              or btrim(p_address_text) is distinct from coalesce(v_old_text, ''));
end $function$;

revoke all on function public.customer_set_order_address(uuid, text, double precision, double precision) from public;
revoke all on function public.customer_set_order_address(uuid, text, double precision, double precision) from anon;
grant execute on function public.customer_set_order_address(uuid, text, double precision, double precision) to authenticated;
