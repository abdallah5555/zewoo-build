-- 0296 — تسوية تلقائية لصفوف الكاش عند التسليم
-- الفلوس اللي المندوب دفعها للمحل واللي قبضها من العميل لنفس الأوردر هي نفس
-- الفلوس مسجلة مرتين. عند التسليم بيتقفلوا مقابل بعض؛ ولو مش متساويين الفرق
-- بس بيفضل مفتوح بسبب مكتوب. مفيش تحويل فلوس هنا — ده قفل دفتري.
create or replace function public._settle_order_cash(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $fn$
declare
    v_paid      integer := 0;
    v_collected integer := 0;
    v_net       integer;
    v_paid_id   uuid;
    v_coll_id   uuid;
    v_closed    integer := 0;
begin
    select coalesce(sum(amount_cents), 0), (array_agg(id))[1]
      into v_paid, v_paid_id
      from public.cash_ledger
     where order_id = p_order_id and status = 'open' and kind = 'courier_paid_shop';

    select coalesce(sum(amount_cents), 0), (array_agg(id))[1]
      into v_collected, v_coll_id
      from public.cash_ledger
     where order_id = p_order_id and status = 'open' and kind = 'courier_collected_customer';

    -- أجر التوصيل بيتقفل هنا بس: التسليم هو اللحظة اللي بقى فيها مستحق فعلاً.
    -- التحصيل (courier_collected_delivery) صف تاني ومتقفلش مع الأجر.
    update public.cash_ledger
       set status = 'settled', settled_at = now(),
           note = 'أجر التوصيل — اتقفل عند التسليم'
     where order_id = p_order_id and status = 'open' and kind = 'courier_delivery_earning';

    if v_paid = 0 and v_collected = 0 then
        return jsonb_build_object('closed', 0, 'net_cents', 0, 'kept_open', null);
    end if;

    -- طرف واحد بس موجود: مفيش حاجة نقفلها، بنسيبها مفتوحة ومكتوب عليها ليه.
    if v_paid = 0 or v_collected = 0 then
        update public.cash_ledger
           set note = 'مستني الطرف التاني من التسوية (اتسجل طرف واحد بس)'
         where id = coalesce(v_paid_id, v_coll_id);
        return jsonb_build_object('closed', 0, 'net_cents', v_collected - v_paid,
                                  'kept_open', coalesce(v_paid_id, v_coll_id));
    end if;

    v_net := v_collected - v_paid;

    if v_net = 0 then
        update public.cash_ledger
           set status = 'settled', settled_at = now(),
               note = coalesce(nullif(btrim(coalesce(note, '')), ''), 'تسوية تلقائية عند التسليم')
         where order_id = p_order_id and status = 'open'
           and kind in ('courier_paid_shop', 'courier_collected_customer');
        get diagnostics v_closed = row_count;
        return jsonb_build_object('closed', v_closed, 'net_cents', 0, 'kept_open', null);
    end if;

    -- مش متساويين: الطرف الأصغر بيتقفل، والفرق بيفضل على الطرف الأكبر.
    if v_net > 0 then
        update public.cash_ledger
           set status = 'settled', settled_at = now(),
               note = coalesce(nullif(btrim(coalesce(note, '')), ''), 'تسوية تلقائية عند التسليم')
         where id = v_paid_id;
        update public.cash_ledger
           set amount_cents = v_net,
               note = 'فرق تسوية عند التسليم: المقبوض من العميل أكتر من المدفوع للمحل'
         where id = v_coll_id;
        return jsonb_build_object('closed', 1, 'net_cents', v_net, 'kept_open', v_coll_id);
    else
        update public.cash_ledger
           set status = 'settled', settled_at = now(),
               note = coalesce(nullif(btrim(coalesce(note, '')), ''), 'تسوية تلقائية عند التسليم')
         where id = v_coll_id;
        update public.cash_ledger
           set amount_cents = -v_net,
               note = 'فرق تسوية عند التسليم: المدفوع للمحل أكتر من المقبوض من العميل'
         where id = v_paid_id;
        return jsonb_build_object('closed', 1, 'net_cents', v_net, 'kept_open', v_paid_id);
    end if;
end
$fn$;

CREATE OR REPLACE FUNCTION public.order_transition(p_order_id uuid, p_target text, p_note text DEFAULT NULL::text, p_code text DEFAULT NULL::text, p_courier_id uuid DEFAULT NULL::uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order    public.orders;
    v_actor    uuid := auth.uid();
    v_role     text := public.my_role();
    v_ops      boolean := (public.my_role() = 'ops');
    v_customer boolean;
    v_courier  boolean;
    v_blocking integer;
    v_notready integer;
    v_unclosed integer;
    v_picked   integer;
    v_code     text;
    v_ref      record;
begin
    -- الأوردر اللي بيتلغي لوحده مالوش مستخدم وراه. العلم ده بيتظبط بس جوه
    -- public.expire_unaccepted_orders() ولمدة جملة واحدة، عشان الإلغاء التلقائي
    -- يتكتب في السجل باسم النظام، مش باسم حد من الناس.
    if coalesce(current_setting('delivery.system_transition', true), '') = 'on' then
        v_actor := null;
        v_role  := 'system';
        v_ops   := true;
    end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.status = p_target then raise exception 'ORDER_ALREADY_%', p_target; end if;
    if v_order.status in ('delivered', 'cancelled', 'failed') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    v_customer := (v_order.customer_id = v_actor);

    -- نفس الحكاية من الباب التاني: العميل ما يقدرش يأكد أو يجهّز أوردره.
    if v_customer and p_target in ('confirmed', 'ready') then
        raise exception 'CANNOT_ACT_ON_OWN_ORDER';
    end if;
    v_courier  := (v_order.courier_id is not null and v_order.courier_id = v_actor);

    if p_target = 'confirmed' then
        if v_order.status <> 'placed' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or public.is_order_shop_member(p_order_id)) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_blocking from public.order_shops
         where order_id = p_order_id and status = 'pending';
        if v_blocking > 0 then raise exception 'SHOPS_NOT_ALL_ACCEPTED'; end if;

    elsif p_target = 'ready' then
        if v_order.status <> 'confirmed' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or public.is_order_shop_member(p_order_id)) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_notready from public.order_shops
         where order_id = p_order_id and status not in ('dropped', 'rejected', 'ready');
        if v_notready > 0 then raise exception 'SHOPS_NOT_ALL_READY'; end if;

    elsif p_target = 'assigned' then
        if v_order.status <> 'ready' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if v_ops then
            if p_courier_id is null then raise exception 'COURIER_REQUIRED'; end if;
        else
            if v_role <> 'courier' then raise exception 'NOT_ALLOWED'; end if;
            if not exists (select 1 from public.order_offers
                           where order_id = p_order_id
                             and courier_id = v_actor and response = 'accepted') then
                raise exception 'NO_ACCEPTED_OFFER';
            end if;
            p_courier_id := v_actor;
        end if;
        update public.orders
           set courier_id = p_courier_id, assigned_at = now(), updated_at = now()
         where id = p_order_id;
        update public.couriers
           set first_order_at = coalesce(first_order_at, now())
         where profile_id = p_courier_id;

    elsif p_target = 'picking_up' then
        if v_order.status not in ('assigned', 'ready', 'confirmed') then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_picked from public.order_shops
         where order_id = p_order_id and picked_up_at is not null;
        if v_picked = 0 then raise exception 'NOTHING_PICKED_UP_YET'; end if;

    elsif p_target = 'delivering' then
        if v_order.status not in ('picking_up', 'assigned') then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_blocking from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected')
           and picked_up_at is null;
        if v_blocking > 0 then raise exception 'SHOPS_NOT_ALL_PICKED_UP'; end if;

    elsif p_target = 'delivered' then
        if v_order.status <> 'delivering' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if v_ops then
            null;
        elsif v_courier then
            select code into v_code from public.order_codes where order_id = p_order_id;
            if p_code is null or v_code is null or p_code <> v_code then
                raise exception 'WRONG_DELIVERY_CODE';
            end if;
        else
            raise exception 'NOT_ALLOWED';
        end if;

        -- A trip is never free. Closing a delivery with no fee row would leave the
        -- money in his pocket and out of every book, and it cannot be fixed once the
        -- order is closed.
        if v_order.delivery_fee_cents > 0
           and not exists (select 1 from public.cash_ledger l
                            where l.order_id = p_order_id
                              and l.kind = 'courier_delivery_earning') then
            raise exception 'DELIVERY_FEE_NOT_RECORDED';
        end if;

        select count(*) into v_unclosed from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected')
           and payment_status not in ('cash_collected', 'transfer_confirmed');
        if v_unclosed > 0 then raise exception 'PAYMENT_NOT_CLOSED'; end if;

    elsif p_target = 'failed' then
        if v_order.status not in ('assigned', 'picking_up', 'delivering') then
            raise exception 'BAD_FROM_%', v_order.status;
        end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        if p_note is null or length(btrim(p_note)) = 0 then raise exception 'NOTE_REQUIRED'; end if;

    elsif p_target = 'cancelled' then
        if v_order.status not in ('placed', 'confirmed', 'ready', 'assigned') then
            -- العميل بيشوف رسالة مفهومة لو المندوب خد الأوردر، مش كود داخلي.
            select count(*) into v_picked from public.order_shops
             where order_id = p_order_id and picked_up_at is not null;
            if v_picked > 0 then raise exception 'ALREADY_PICKED_UP_CANNOT_CANCEL'; end if;
            raise exception 'BAD_FROM_%', v_order.status;
        end if;
        if not (v_ops or v_customer) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_picked from public.order_shops
         where order_id = p_order_id and picked_up_at is not null;
        if v_picked > 0 then raise exception 'ALREADY_PICKED_UP_CANNOT_CANCEL'; end if;

    else
        raise exception 'UNKNOWN_TARGET_%', p_target;
    end if;

    update public.orders
       set status = p_target,
           updated_at = now(),
           ready_at = case when p_target = 'ready' then now() else ready_at end,
           delivered_at = case when p_target = 'delivered' then now() else delivered_at end,
           closed_at = case when p_target in ('delivered', 'cancelled', 'failed') then now() else closed_at end
     where id = p_order_id;

    -- تسوية تلقائية عند التسليم: صف كاش المحل وصف كاش العميل لنفس الأوردر
    -- بيتقفلوا مقابل بعض. لو مش متساويين، الفرق بس بيفضل مفتوح بسبب مكتوب.
    if p_target = 'delivered' then
        perform public._settle_order_cash(p_order_id);
    end if;

    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null
       and p_target in ('delivered', 'cancelled', 'failed');

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, v_actor, v_role, 'order_' || p_target, v_order.status, p_target, p_note);

    -- Money the customer already sent must go back to him. A wallet transfer that
    -- was claimed or confirmed stays with the shop, so it is recorded as a refund
    -- the moment the order is cancelled; the shop sees the line and ops sees a flag.
    if p_target = 'cancelled' then
        for v_ref in select id from public.order_shops where order_id = p_order_id loop
            perform public._refund_shop_payment(v_ref.id);
        end loop;
    end if;

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $function$
