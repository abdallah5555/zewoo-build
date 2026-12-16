-- 0139: فلوس المحل بتتقسم على السيرفر، مش في التطبيق
--
-- المشكلة: shop_day كان بيرجّع رقم واحد (sold_cents) للتورت اللي عدّى، والتطبيق
-- كان بيحاول يستنتج منه المقفول واللي لسه مستني والملغي. الاستنتاج ده هو اللي
-- خلّى شاشة الفلوس بتوري فلوس لسه ما كسبهاش كأنها كسبتها.
--
-- الحل: السيرفر يقسّم بنفسه. الحقول الجديدة:
--   earned_cents / earned_count   = اتسلّم وخلص، ده اللي المحل كسبه فعلاً
--   pending_cents / pending_count = لسه مستني موافقة المحل (stop = pending)
--   cancelled_cents / cancelled_count = اترفض أو اتشال أو الأوردر اتلغى
-- وكلها لنفس اليوم بتوقيت القاهرة، ونفس بداية اليوم اللي shop_day بيستخدمها.
-- باقي الحقول زي ما هي، فالتطبيق القديم ما بيتكسرش لو ما قراش الجديدة.

create or replace function public.shop_day(p_shop_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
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
       and os.status not in ('rejected', 'dropped')
       and o.status = 'delivered';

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
       and (os.status in ('rejected', 'dropped') or o.status in ('cancelled', 'failed'));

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
