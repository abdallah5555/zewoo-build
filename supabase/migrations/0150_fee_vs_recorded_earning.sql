-- 0150: رسم التوصيل ما يتغيّرش تحت أجرة مسجلة من غير ما حد يعرف
--
-- ليه: _recompute_order_fee بتعيد حساب الرسم لما محل يشيل نفسه. لو كان للمندوب
-- سطر أجرة مسجل على الأوردر، كان الرسم هيتغيّر والسطر يفضل زي ما هو — يعني
-- مندوب مسجل له ٢١٠٠ والأوردر بيقول ١٥٠٠ ومفيش حاجة في النظام تلاحظ.
-- القاعدة:
--   • مفيش سطر أجرة: زي ما هو.
--   • سطر لسه مفتوح (ما اتسوّاش): بيتعدّل مع الرسم، وفيه حدث مسجل بالفرق.
--   • سطر متسوّى: الرسم ما بيتغيّرش، والدالة بترفض بـDELIVERY_FEE_LOCKED.
-- الرقم اللي المندوب اتسوّى عليه ميتغيّرش في أي اتجاه.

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
    v_charge   integer;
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
            raise exception 'DELIVERY_FEE_LOCKED recorded=% new=%', v_earn, v_fee;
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
