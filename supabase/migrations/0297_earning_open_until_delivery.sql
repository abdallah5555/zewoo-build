-- 0297 — أجر المندوب يفضل open لحد التسليم
-- courier_collect_delivery_fee كان بيكتب courier_delivery_earning بـsettled لحظة
-- التحصيل، يعني الأجر مدفوع والمندوب لسه ما سلّمش. لو الأوردر ضاع أو اتلغى،
-- الفلوس معلقة. دلوقتي بيفضل open، وبيتقفل جوه _settle_order_cash عند التسليم.
-- التحصيل (courier_collected_delivery) صف منفصل ومتقفلش مع الأجر.

begin;

CREATE OR REPLACE FUNCTION public.courier_collect_delivery_fee(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order public.orders;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.courier_id is distinct from auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.status not in ('picking_up','delivering') then
        raise exception 'ORDER_NOT_IN_DELIVERY_%', v_order.status;
    end if;

    if exists (select 1 from public.cash_ledger
                where order_id = p_order_id and kind = 'courier_collected_delivery') then
        raise exception 'DELIVERY_FEE_ALREADY_COLLECTED';
    end if;

    if v_order.delivery_fee_cents > 0 then
        -- The fee is his own money, so the row is born settled: it records how the
        -- earning was paid instead of adding cash he owes the platform.
        insert into public.cash_ledger (order_id, courier_id, kind, amount_cents,
                                        status, settled_at, settled_by, note)
        values (p_order_id, auth.uid(), 'courier_collected_delivery',
                v_order.delivery_fee_cents, 'settled', now(), auth.uid(),
                'delivery fee collected in cash from the customer');
    end if;

    -- الأجر **مستحق** مش مدفوع: بيفضل open لحد لحظة التسليم، وبعدها يتقفل مع
    -- التسوية. التحصيل (courier_collected_delivery) حاجة تانية ومتقفلش معاه.
    -- قبل كده كان بيتكتب settled وهو لسه ما سلّمش، فلو الأوردر ضاع أو اتلغى
    -- يبقى الأجر مدفوع والفلوس معلقة.
    insert into public.cash_ledger (order_id, courier_id, kind, amount_cents,
                                    status, note)
    values (p_order_id, auth.uid(), 'courier_delivery_earning',
            v_order.delivery_fee_cents, 'open',
            'أجر التوصيل مستحق — بيتقفل عند التسليم')
    on conflict (order_id) where kind = 'courier_delivery_earning' do update
       set amount_cents = excluded.amount_cents,
           note = excluded.note,
           -- لو كان اتقفل قبل كده (أوردر قديم) ما بنفتحوش تاني.
           status = case when public.cash_ledger.status = 'settled' then 'settled' else 'open' end;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'courier', 'delivery_fee_collected', 'cash from customer');

    return jsonb_build_object('delivery_fee_cents', v_order.delivery_fee_cents);
end $function$
;

commit;
