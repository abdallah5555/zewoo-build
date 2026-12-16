-- 0122: نفس الشخص ما يبقاش على ناحيتين من نفس الأوردر.
--
-- عميل شغال في محل هيحصل كتير. لو بقى عضو في المحل بعد ما طلب منه، يقدر
-- يقبل أوردره بنفسه، يجهّزه، يرفضه، أو يأكد إنه استلم تحويل من نفسه. الحجب
-- هنا في السيرفر مش في الشاشة، لأن الشاشة مش ضمان.
--
-- المرفوض: accepted / preparing / ready / rejected من ناحية المحل،
-- و confirmed / ready من order_transition، و payment_confirm_transfer.
-- المسموح زي ما هو: dropped (العميل بيشيل محل من سلته)، والإلغاء، وأي حاجة
-- من ناحية التوصيل.
--
-- وطلب العميل من محل تاني (هو موظف في محل مختلف) أوردر عادي زي أي عميل.

begin;

create or replace function public.order_shop_transition(
    p_order_shop_id uuid,
    p_target text,
    p_note text default null::text)
returns public.order_shops
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop     public.order_shops;
    v_order    public.orders;
    v_role     text := public.my_role();
    v_ops      boolean := (public.my_role() = 'ops');
    v_member   boolean;
    v_customer boolean;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    -- اللي طالب الأوردر ما يشتغلش عليه من ناحية المحل: قبول، تجهيز، جاهز،
    -- أو رفض. حتى لو بقى عضو في المحل بعد ما طلب، القرار ده مش قراره على
    -- أوردره هو. الإلغاء (dropped) مش داخل هنا لأنه فعل العميل نفسه.
    if v_order.customer_id = auth.uid()
       and p_target in ('accepted', 'preparing', 'ready', 'rejected') then
        raise exception 'CANNOT_ACT_ON_OWN_ORDER';
    end if;

    -- An order that is cancelled or failed is over. The shop cannot accept, start,
    -- finish or drop it any more, because the work it is holding no longer exists.
    if v_order.status in ('cancelled', 'failed') and not v_ops then
        raise exception 'ORDER_TOO_LATE_%', v_order.status;
    end if;

    -- العضو لازم يكون معاه صلاحية الأوردر، مش مجرد عضو في المحل.
    v_member   := public.shop_has_perm(v_shop.shop_id, 'orders');
    v_customer := (v_order.customer_id = auth.uid());

    if p_target = 'accepted' then
        if v_shop.status <> 'pending' then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        update public.order_shops set status = 'accepted', accepted_at = now()
         where id = p_order_shop_id;

    elsif p_target = 'preparing' then
        if v_shop.status <> 'accepted' then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        update public.order_shops set status = 'preparing' where id = p_order_shop_id;

    elsif p_target = 'ready' then
        if v_shop.status not in ('accepted', 'preparing') then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        update public.order_shops set status = 'ready', ready_at = now()
         where id = p_order_shop_id;

    elsif p_target = 'rejected' then
        if v_shop.status not in ('pending', 'accepted', 'preparing') then
            raise exception 'BAD_FROM_%', v_shop.status;
        end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        if p_note is null or length(btrim(p_note)) = 0 then raise exception 'REASON_REQUIRED'; end if;
        if v_order.status not in ('placed', 'confirmed', 'ready', 'assigned') then
            raise exception 'ORDER_TOO_LATE_%', v_order.status;
        end if;
        update public.order_shops set status = 'rejected', reject_reason = p_note
         where id = p_order_shop_id;

    elsif p_target = 'dropped' then
        if v_shop.status in ('rejected', 'dropped') then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if v_shop.picked_up_at is not null then raise exception 'ALREADY_PICKED_UP'; end if;
        if not (v_ops or v_customer) then raise exception 'NOT_ALLOWED'; end if;
        if v_order.status not in ('placed', 'confirmed', 'ready', 'assigned') then
            raise exception 'ORDER_TOO_LATE_%', v_order.status;
        end if;
        update public.order_shops set status = 'dropped' where id = p_order_shop_id;

    else
        raise exception 'UNKNOWN_TARGET_%', p_target;
    end if;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state, note)
    values (v_order.id, p_order_shop_id, auth.uid(), v_role, 'shop_' || p_target, v_shop.status, p_target, p_note);

    -- المحل خرج من السلة: نرجّع التحويل لو كان اتحوّل، ونعيد حساب السعر
    if p_target in ('rejected', 'dropped') then
        perform public._refund_shop_payment(p_order_shop_id);
        perform public._recompute_order_fee(v_order.id);
    end if;

    perform public._order_advance(v_order.id);

    select * into v_shop from public.order_shops where id = p_order_shop_id;
    return v_shop;
end $function$;

create or replace function public.order_transition(
    p_order_id uuid,
    p_target text,
    p_note text default null::text,
    p_code text default null::text,
    p_courier_id uuid default null::uuid)
returns public.orders
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
end $function$;

create or replace function public.payment_confirm_transfer(p_order_shop_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_ok    boolean;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    -- المحل بيأكد إنه استلم التحويل؛ اللي دفع ما يأكدش لنفسه إنه دفع.
    if v_order.customer_id = auth.uid() then
        raise exception 'CANNOT_ACT_ON_OWN_ORDER';
    end if;

    v_ok := (public.my_role() = 'ops')
            or public.is_shop_member(v_shop.shop_id)
            or (v_order.kind = 'buy_for_me' and v_order.courier_id = auth.uid());
    if not v_ok then raise exception 'NOT_ALLOWED'; end if;

    if v_order.status in ('cancelled', 'failed', 'delivered') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;
    if v_shop.payment_method <> 'wallet' then raise exception 'NOT_A_TRANSFER_SHOP'; end if;
    if v_shop.payment_status = 'transfer_confirmed' then raise exception 'ALREADY_CONFIRMED'; end if;
    if v_shop.payment_status not in ('transfer_claimed','unpaid') then
        raise exception 'BAD_FROM_%', v_shop.payment_status;
    end if;

    update public.order_shops set payment_status = 'transfer_confirmed'
     where id = p_order_shop_id;

    insert into public.payments (order_id, order_shop_id, method, status, amount_cents,
                                 confirmed_at, confirmed_by)
    values (v_order.id, p_order_shop_id, 'wallet', 'transfer_confirmed', v_shop.subtotal_cents,
            now(), auth.uid())
    on conflict (order_shop_id) do update
        set status = 'transfer_confirmed', confirmed_at = now(), confirmed_by = auth.uid();

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state)
    values (v_order.id, p_order_shop_id, auth.uid(), public.my_role(), 'transfer_confirmed',
            v_shop.payment_status, 'transfer_confirmed');
end $function$;

notify pgrst, 'reload schema';
commit;
