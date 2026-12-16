-- 0154: تسوية السطر مش دفع، واللي دفع المحل يبان إنه ليه فلوس
--
-- ليه: 0153 كانت بتقفل سطر courier_paid_shop بعلامة platform_borne، فالحساب
-- بقى متساوي والمندوب لسه برة جيبه. القاعدة الجديدة: السطر بيفضل مفتوح ومعلّم
-- platform_borne، والتسوية هي اللي بتدفعه وبتقفله وبتسجل مين صرف.
-- وبنفس المناسبة: shop_day بقى يحسب الوقفة اللي المحل اتقبض فلوسها في اللي
-- المحل كسبه، مش في الملغي.

begin;

alter table public.cash_ledger
  add column if not exists platform_borne boolean not null default false;

-- رجوع الصفين اللي اتقفلوا بالغلط: مفتوحين تاني، وعلامة إنهم على حساب المنصة.
update public.cash_ledger
   set status = 'open',
       settled_at = null,
       settled_by = null,
       platform_borne = true,
       note = 'platform_borne: order cancelled after the courier paid the shop (owed to the courier until settled)'
 where status = 'settled'
   and settled_by is null
   and coalesce(note, '') like 'platform_borne: order closed after the courier paid the shop%';

CREATE OR REPLACE FUNCTION public.courier_wallet()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_zone public.zones;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select z.* into v_zone
      from public.orders o join public.zones z on z.id = o.zone_id
     where o.courier_id = auth.uid()
     order by o.placed_at desc
     limit 1;
    if not found then
        -- لسه معملش توصيل: بناخد الزون اللي فيها أكتر محلات (المنطقة الشغالة)
        select z.* into v_zone
          from public.zones z
         where z.is_active
         order by (select count(*) from public.shops s where s.zone_id = z.id) desc,
                  z.created_at
         limit 1;
    end if;

    return jsonb_build_object(
        'is_available', (select coalesce(is_available, false) from public.couriers
                          where profile_id = auth.uid()),
        'is_suspended', (select coalesce(is_suspended, false) from public.couriers
                          where profile_id = auth.uid()),
        'suspended_reason', (select suspended_reason from public.couriers
                              where profile_id = auth.uid()),
        'deliveries_total', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'),
        'deliveries_today', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'
                                and delivered_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo'),
        -- اللي ليه عند المنصة: أجور الرحلات + أي فلوس دفعها من جيبه في أوردر
        -- المنصة لغته (platform_borne)، لحد ما التسوية تصرفها.
        'earning_open_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                where courier_id = auth.uid()
                                  and status = 'open'
                                  and (kind = 'courier_delivery_earning' or platform_borne)),
        'earning_settled_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                   where courier_id = auth.uid()
                                     and kind = 'courier_delivery_earning' and status = 'settled'),
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()),
        'cash_limit_cents', coalesce(v_zone.courier_cash_limit_cents, 0),
        'capacity_stops', public.courier_capacity_stops(auth.uid()),
        'active_stops', public.courier_active_stops(auth.uid()));
end $function$;

CREATE OR REPLACE FUNCTION public.shop_day(p_shop_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
    v_count integer := 0;
    v_sold  integer := 0;
    v_earned_count integer := 0;
    v_earned_sum integer := 0;
    v_pending_count integer := 0;
    v_pending_sum integer := 0;
    v_cancelled_count integer := 0;
    v_cancelled_sum integer := 0;
    v_orders jsonb := '[]'::jsonb;
    v_refund_count integer := 0;
    v_refund_sum integer := 0;
    v_refunds jsonb := '[]'::jsonb;
begin
    if not (public.my_role() = 'ops' or public.shop_has_perm(p_shop_id, 'today_money')) then
        raise exception 'NOT_ALLOWED';
    end if;

    select count(*), coalesce(sum(os.subtotal_cents), 0)
      into v_count, v_sold
      from public.order_shops os
      join public.orders o on o.id = os.order_id
     where os.shop_id = p_shop_id
       and os.created_at >= v_start
       and os.status not in ('rejected', 'dropped')
       and o.status not in ('cancelled', 'failed');

    -- اتسلّم وخلص: الفلوس اللي المحل كسبها فعلاً.
    select count(*), coalesce(sum(os.subtotal_cents), 0)
      into v_earned_count, v_earned_sum
      from public.order_shops os
      join public.orders o on o.id = os.order_id
     where os.shop_id = p_shop_id
       and os.created_at >= v_start
       and (
            (os.status not in ('rejected', 'dropped') and o.status = 'delivered')
            -- وقفة المحل اتقبض فلوسها (كاش للمحل أو كاش اتحصّل من العميل) هي
            -- فلوس كسبها المحل حتى لو الأوردر اتلغى بعد كده.
            or coalesce(os.payment_status, 'unpaid') in ('cash_paid_to_shop', 'cash_collected')
           );

    -- لسه مستني موافقة المحل: مش مكسب ومش ملغي.
    select count(*), coalesce(sum(os.subtotal_cents), 0)
      into v_pending_count, v_pending_sum
      from public.order_shops os
      join public.orders o on o.id = os.order_id
     where os.shop_id = p_shop_id
       and os.created_at >= v_start
       and os.status = 'pending'
       and o.status not in ('cancelled', 'failed');

    -- ملغي: المحل رفض أو شال، أو الأوردر نفسه اتلغى أو فشل.
    select count(*), coalesce(sum(os.subtotal_cents), 0)
      into v_cancelled_count, v_cancelled_sum
      from public.order_shops os
      join public.orders o on o.id = os.order_id
     where os.shop_id = p_shop_id
       and os.created_at >= v_start
       and (os.status in ('rejected', 'dropped') or o.status in ('cancelled', 'failed'))
       and coalesce(os.payment_status, 'unpaid') not in ('cash_paid_to_shop', 'cash_collected');

    select coalesce(jsonb_agg(row_to_json(t) order by t.at desc), '[]'::jsonb) into v_orders
      from (
        select o.code, o.status as order_status, os.status as stop_status,
               os.subtotal_cents, os.payment_method, os.payment_status,
               os.created_at as at
          from public.order_shops os
          join public.orders o on o.id = os.order_id
         where os.shop_id = p_shop_id
           and os.created_at >= v_start
         order by os.created_at desc
         limit 50
      ) t;

    select count(*), coalesce(sum(os.subtotal_cents), 0)
      into v_refund_count, v_refund_sum
      from public.order_shops os
     where os.shop_id = p_shop_id
       and os.payment_status = 'refunded'
       and os.refund_returned_at is null;

    select coalesce(jsonb_agg(row_to_json(r) order by r.at), '[]'::jsonb) into v_refunds
      from (
        select o.code, os.subtotal_cents as amount_cents, os.created_at as at,
               pr.full_name as customer_name, pr.phone as customer_phone
          from public.order_shops os
          join public.orders o on o.id = os.order_id
          left join public.profiles pr on pr.id = o.customer_id
         where os.shop_id = p_shop_id
           and os.payment_status = 'refunded'
           and os.refund_returned_at is null
      ) r;

    return jsonb_build_object(
        'day_start', v_start,
        'orders_count', v_count,
        'sold_cents', v_sold,
        'earned_cents', v_earned_sum,
        'earned_count', v_earned_count,
        'pending_cents', v_pending_sum,
        'pending_count', v_pending_count,
        'cancelled_cents', v_cancelled_sum,
        'cancelled_count', v_cancelled_count,
        'refund_owed_count', v_refund_count,
        'refund_owed_cents', v_refund_sum,
        'net_cents', v_earned_sum - v_refund_sum,
        'orders', v_orders,
        'refunds', v_refunds);
end $function$;


create or replace function public.courier_open_cash_cents(p_profile_id uuid)
returns integer
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
    -- الفلوس اللي في إيده فعلاً. الصفوف اللي على حساب المنصة مش منها.
    select coalesce(sum(case when kind = 'courier_paid_shop' then amount_cents
                              when kind = 'courier_collected_customer' then -amount_cents
                              else 0 end), 0)::integer
    from public.cash_ledger
    where courier_id = p_profile_id and status = 'open' and not platform_borne
$function$;

create or replace function public.ops_settle_courier_cash(p_courier_id uuid)
returns bigint
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_cash  bigint;
    v_owed  bigint;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    -- اللي في إيده (بيسلّمه) ناقص اللي له عند المنصة (المنصة بتدفعه).
    select coalesce(sum(case when kind = 'courier_paid_shop' then amount_cents
                             when kind = 'courier_collected_customer' then -amount_cents
                             else 0 end), 0)
      into v_cash
      from public.cash_ledger
     where courier_id = p_courier_id and status = 'open' and not platform_borne;

    select coalesce(sum(amount_cents), 0)
      into v_owed
      from public.cash_ledger
     where courier_id = p_courier_id and status = 'open' and platform_borne;

    update public.cash_ledger
       set status = 'settled', settled_at = now(), settled_by = auth.uid()
     where courier_id = p_courier_id and status = 'open';

    return v_cash - v_owed;
end $function$;

commit;
