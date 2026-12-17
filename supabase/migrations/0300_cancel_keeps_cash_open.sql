-- 0300 — إلغاء الأوردر بعد الاستلام ما بيتقفلش على الكاش
-- كان بيرمي CASH_ALREADY_COLLECTED، فالأوردر اللي فيه كاش في إيد مندوب كان
-- بيتعلّق للأبد: الأوبس مش قادرة تلغيه والمندوب مش قادر يسلّمه.
-- القرار (١٧ ديسمبر): الإلغاء بيعدّي، وصف الكاش بيفضل **مفتوح** كدين على
-- المندوب لحد ما حد يسوّيه بإيده. الإلغاء ما بيمسحش دين.
-- وفي نفس الشاشة خيار اختياري: «المندوب رجّع الكاش» → الصفوف تتقفل بسبب
-- مكتوب وsettled_by. مش شرط للإلغاء.
begin;

drop function if exists public.ops_force_cancel_order(uuid, text, boolean);

CREATE OR REPLACE FUNCTION public.ops_force_cancel_order(p_order_id uuid, p_note text, p_pay_courier_fee boolean DEFAULT true, p_cash_returned boolean DEFAULT false)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order      public.orders;
    v_shop       record;
    v_picked     integer := 0;
    v_cash_in    integer := 0;
    v_refunded   integer := 0;
    v_owed_back  integer := 0;
    v_fee        integer := 0;
begin
    perform public._ops_guard();
    if p_note is null or length(btrim(p_note)) < 3 then raise exception 'NOTE_REQUIRED'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.status in ('delivered', 'cancelled', 'failed') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    select count(*) into v_picked
      from public.order_shops where order_id = p_order_id and picked_up_at is not null;

    -- لسه محدش استلم: الإلغاء العادي بكل شروطه.
    if v_picked = 0 and v_order.status in ('placed', 'confirmed', 'ready', 'assigned') then
        return public.order_transition(p_order_id, 'cancelled', btrim(p_note));
    end if;

    -- العميل دفع كاش في إيد المندوب: الإلغاء بيعدّي، والكاش بيفضل **دين مفتوح**
    -- على المندوب في دفتر الكاش لحد ما حد يسوّيه بإيده. الإلغاء ما بيمسحش دين.
    -- ولو الأوبس أكدت إن المندوب رجّع الكاش، الصفوف بتتقفل في نفس اللحظة بسبب
    -- مكتوب ومين أكده.
    select count(*) into v_cash_in
      from public.order_shops
     where order_id = p_order_id and payment_status = 'cash_collected';

    for v_shop in
        select * from public.order_shops
         where order_id = p_order_id and status <> 'dropped'
    loop
        if v_shop.payment_method = 'wallet'
           and v_shop.payment_status in ('transfer_claimed', 'transfer_confirmed') then
            perform public._refund_shop_payment(v_shop.id);
            v_refunded := v_refunded + v_shop.subtotal_cents;
        elsif v_shop.payment_method = 'cash'
              and v_shop.payment_status = 'cash_paid_to_shop' then
            v_owed_back := v_owed_back + v_shop.subtotal_cents;
        end if;
    end loop;

    if p_pay_courier_fee and v_order.courier_id is not null and v_order.delivery_fee_cents > 0 then
        v_fee := v_order.delivery_fee_cents;
        insert into public.cash_ledger (order_id, courier_id, kind, amount_cents, status, note)
        values (p_order_id, v_order.courier_id, 'courier_delivery_earning', v_fee, 'open',
                'delivery fee on an order cancelled after pickup, paid by the platform')
        on conflict (order_id) where kind = 'courier_delivery_earning' do nothing;
    end if;

    if p_cash_returned then
        update public.cash_ledger
           set status = 'settled',
               settled_at = now(),
               settled_by = auth.uid(),
               note = 'المندوب رجّع الكاش — تأكيد الأوبس عند إلغاء الأوردر'
         where order_id = p_order_id
           and status = 'open'
           and kind in ('courier_collected_customer', 'courier_collected_delivery', 'courier_paid_shop');
    end if;

    update public.orders
       set status = 'cancelled',
           closed_at = now(),
           updated_at = now(),
           needs_help = false,
           needs_help_at = null
     where id = p_order_id;

    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null;

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, auth.uid(), 'ops', 'order_cancelled_after_pickup',
            v_order.status, 'cancelled', btrim(p_note));

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'ops', 'cancel_money_settled',
            format('courier fee %s · cash paid back to courier %s · refunded to customer %s (piastres)',
                   v_fee, v_owed_back, v_refunded));

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $function$
;

commit;
