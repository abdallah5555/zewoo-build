-- 0148: المشوار اللي اتلغى وهو ماسكه بيدخل سجل يومه
-- (نص الـbuild lane زي ما هو. الرقم اتغيّر من 0144 لـ0148 لأن 0144 محجوز.
--  زوّدت سطر revoke واحد زي باقي الدوال، والـACL أصلاً مش بيتصفّر بالـreplace.)

-- ليه: courier_day بترجّع الأوردرات اللي status='delivered' بس. فمندوب مشي
-- مشوار واتلغى عليه (ويمكن المنصة تكون سجلت له أجره) مايلاقيش أي أثر للمشوار
-- بعد ما الكارت يقفل، ولو حصل خلاف على إنه كان على الأوردر ده، تطبيقه نفسه
-- مش يقدر يثبته. الدالة بترجّع كمان المشاوير الملغية اللي كان ماسكها في نفس
-- اليوم، وبتبيّن الأجرة اتسجلت ولا لأ، من غير ما تدخل في إجمالي الأرباح.

create or replace function public.courier_day()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
    v_trips jsonb;
    v_cancelled jsonb;
    v_count integer;
    v_earn  integer;
    v_unrec integer;
    v_unrec_sum integer;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select coalesce(jsonb_agg(row_to_json(t) order by t.delivered_at), '[]'::jsonb) into v_trips
      from (
        select o.id as order_id,
               o.code,
               o.delivered_at,
               o.kind,
               o.delivery_fee_cents as fee_cents,
               exists (select 1 from public.cash_ledger l
                        where l.order_id = o.id and l.kind = 'courier_delivery_earning') as fee_recorded,
               exists (select 1 from public.cash_ledger l
                        where l.order_id = o.id and l.kind = 'courier_collected_delivery') as fee_collected,
               (select count(*) from public.order_shops os
                 where os.order_id = o.id and os.status not in ('dropped', 'rejected')) as stops
          from public.orders o
         where o.courier_id = auth.uid()
           and o.status = 'delivered'
           and o.delivered_at >= v_start
      ) t;

    -- الملغي وهو ماسكه: last_courier_id بيفضل بعد الإلغاء (0142)، فالسجل
    -- بيلاقيه حتى لو التليفون كان مقفول وقت الإلغاء.
    select coalesce(jsonb_agg(row_to_json(c) order by c.closed_at), '[]'::jsonb) into v_cancelled
      from (
        select o.id as order_id,
               o.code,
               o.status,
               o.cancel_reason,
               coalesce(o.closed_at, o.updated_at) as closed_at,
               coalesce((select l.amount_cents from public.cash_ledger l
                          where l.order_id = o.id and l.kind = 'courier_delivery_earning'
                          limit 1), 0) as fee_cents,
               exists (select 1 from public.cash_ledger l
                        where l.order_id = o.id and l.kind = 'courier_delivery_earning') as fee_recorded,
               (select count(*) from public.order_shops os
                 where os.order_id = o.id and os.picked_up_at is not null) as picked_stops
          from public.orders o
         where o.last_courier_id = auth.uid()
           and o.status in ('cancelled', 'failed')
           and coalesce(o.closed_at, o.updated_at) >= v_start
      ) c;

    select count(*),
           coalesce(sum((x ->> 'fee_cents')::integer) filter (where (x ->> 'fee_recorded')::boolean), 0),
           count(*) filter (where not (x ->> 'fee_recorded')::boolean),
           coalesce(sum((x ->> 'fee_cents')::integer) filter (where not (x ->> 'fee_recorded')::boolean), 0)
      into v_count, v_earn, v_unrec, v_unrec_sum
      from jsonb_array_elements(v_trips) x;

    return jsonb_build_object(
        'day_start', v_start,
        'trips', v_trips,
        'cancelled_trips', v_cancelled,
        'trips_count', v_count,
        'earning_cents', v_earn,
        'unrecorded_count', v_unrec,
        'unrecorded_cents', v_unrec_sum,
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()));
end $function$;

revoke all on function public.courier_day() from public, anon;
grant execute on function public.courier_day() to authenticated;
