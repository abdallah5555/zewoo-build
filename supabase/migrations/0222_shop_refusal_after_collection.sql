-- 0222: المحل اللي يرفض بعد ما المندوب استلم — الأوردر بيتلغي والمحل بيتحاسب.
--
-- القرار الخامس. قبل كده الرفض بعد الاستلام كان مرفوض خالص (ORDER_TOO_LATE_)،
-- يعني المحل اللي بيكتشف إنه مش قادر يجهّز مكنش قدامه غير إنه يسيب الأوردر
-- واقف والمندوب مستني في الشارع. دلوقتي بيقدر يرفض، بس الحساب عليه:
--   * الأوردر بيتلغي، والعميل بياخد فلوسه من المنصة (نفس مسار القرار التامن).
--   * مشوار المندوب بيتسجل على المحل في shop_charges بنفس اليونيك إندكس،
--     فمفيش سطرين لنفس السبب على نفس الأوردر.
-- مفيش ليدجر كاش اتلمس ومفيش عمود قديم اتغيّر.

create or replace function public._shop_charge_refused_after_collection(p_order_shop_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_os     public.order_shops;
    v_fee    integer;
begin
    select * into v_os from public.order_shops where id = p_order_shop_id;
    if not found then return 0; end if;

    select delivery_fee_cents into v_fee from public.orders where id = v_os.order_id;
    if coalesce(v_fee, 0) <= 0 then return 0; end if;

    insert into public.shop_charges (shop_id, order_id, order_shop_id, kind, amount_cents, note)
    values (v_os.shop_id, v_os.order_id, p_order_shop_id, 'refused_after_collection', v_fee,
            'المحل رفض بعد ما المندوب استلم؛ مشوار المندوب على المحل')
    on conflict (order_shop_id, kind) where order_shop_id is not null do nothing;

    return v_fee;
end $function$;

revoke all on function public._shop_charge_refused_after_collection(uuid) from public;
revoke all on function public._shop_charge_refused_after_collection(uuid) from anon;
revoke all on function public._shop_charge_refused_after_collection(uuid) from authenticated;

CREATE OR REPLACE FUNCTION public.order_shop_transition(p_order_shop_id uuid, p_target text, p_note text DEFAULT NULL::text)
 RETURNS order_shops
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_shop     public.order_shops;
    v_order    public.orders;
    v_role     text := public.my_role();
    v_ops      boolean := (public.my_role() = 'ops');
    v_member   boolean;
    v_customer boolean;
    v_late     boolean := false;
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
        -- أوردر المحفظة ما يتحركش لبيتجهز قبل ما التحويل يتأكد. الكاش بيتحرك
        -- عادي لأنه بيتدفع عند التسليم.
        if coalesce(v_shop.payment_method, 'cash') = 'wallet'
           and coalesce(v_shop.payment_status, 'unpaid') <> 'transfer_confirmed' then
            raise exception 'PAYMENT_NOT_CONFIRMED';
        end if;
        update public.order_shops set status = 'preparing' where id = p_order_shop_id;

    elsif p_target = 'ready' then
        if v_shop.status not in ('accepted', 'preparing') then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        -- نفس الشرط على «جاهز»: الفرع ده بيقبل من accepted مباشرة، فلو الحارس
        -- على preparing بس، المحل يعدّي من accepted لـready ويطبخ من غير تحويل.
        if coalesce(v_shop.payment_method, 'cash') = 'wallet'
           and coalesce(v_shop.payment_status, 'unpaid') <> 'transfer_confirmed' then
            raise exception 'PAYMENT_NOT_CONFIRMED';
        end if;
        update public.order_shops set status = 'ready', ready_at = now()
         where id = p_order_shop_id;

    elsif p_target = 'rejected' then
        if v_shop.status not in ('pending', 'accepted', 'preparing', 'ready', 'picked_up') then
            raise exception 'BAD_FROM_%', v_shop.status;
        end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        if p_note is null or length(btrim(p_note)) = 0 then raise exception 'REASON_REQUIRED'; end if;
        -- المندوب استلم؟ ساعتها الرفض مسموح، بس بحسابه.
        v_late := v_shop.picked_up_at is not null
                  or v_order.status in ('picking_up', 'delivering');
        if not v_late and v_order.status not in ('placed', 'confirmed', 'ready', 'assigned') then
            raise exception 'ORDER_TOO_LATE_%', v_order.status;
        end if;
        update public.order_shops set status = 'rejected', reject_reason = p_note
         where id = p_order_shop_id;

        -- رفض بعد الاستلام: الأوردر بيتلغي، والعميل بياخد فلوسه من المنصة،
        -- والمحل هو اللي بيشيل الحساب: مشوار المندوب + اللي المنصة دفعته.
        if v_late then
            perform public._shop_charge_refused_after_collection(p_order_shop_id);
            perform public._system_cancel_order(
                v_order.id, format('المحل رفض الأوردر بعد ما المندوب استلم: %s', p_note));
        end if;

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
end $function$
