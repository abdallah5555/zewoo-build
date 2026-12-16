-- ============================================================
-- ٠٠٠٤ — المندوب والتوصيل، وقرار «المحل يرفض → الطلب يكمل بالباقي»
-- ============================================================
-- ١. لو محل رفض أو اتشال من السلة: السلة تكمل بالمحلات الباقية،
--    والسعر يتعاد حسابه من جديد (المسافة على الطريق الجديد + سعر التوصيل).
--    ولو مفيش محل فاضل، الطلب يتلغي.
-- ٢. المندوب: قائمة السلال الجاهزة بكل محطة وعنوان التسليم قبل القبول،
--    قبول أو رفض، استلام من كل محل مع تسجيل الدفع، تحصيل من العميل،
--    تسليم بكود ٤ أرقام، وأرباحه.
-- كل ده من نفس الدوال الموجودة في الداتابيز. مفيش سياسة اتفتحت.

-- ============================================================
-- ١. إعادة حساب السعر بعد ما محل يخرج من السلة
-- ============================================================
create or replace function public._recompute_order_fee(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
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
end $$;

revoke all on function public._recompute_order_fee(uuid) from public;

-- إلغاء من جوه النظام (مش من التطبيق): لما مفيش محل فاضل في السلة
create or replace function public._system_cancel_order(p_order_id uuid, p_note text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_status text;
begin
    select status into v_status from public.orders where id = p_order_id for update;
    if not found then return; end if;
    if v_status in ('delivered', 'cancelled', 'failed') then return; end if;

    update public.orders
       set status = 'cancelled', closed_at = now(), updated_at = now()
     where id = p_order_id;
    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null;

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, auth.uid(), 'system', 'order_cancelled', v_status, 'cancelled', p_note);
end $$;

revoke all on function public._system_cancel_order(uuid, text) from public;

-- لو العميل كان حوّل فلوس المحل ده قبل ما يرفض، بنسجّل إن المبلغ راجع
-- (التحويل نفسه بيتم من المحل للعميل بره التطبيق).
create or replace function public._refund_shop_payment(p_order_shop_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop public.order_shops;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then return; end if;
    if v_shop.payment_method <> 'wallet' then return; end if;
    if v_shop.payment_status not in ('transfer_claimed', 'transfer_confirmed') then return; end if;

    update public.order_shops set payment_status = 'refunded' where id = p_order_shop_id;
    update public.payments
       set status = 'refunded', refunded_at = now(), refunded_by = auth.uid(),
           note = coalesce(nullif(note, ''), 'refund recorded when the shop left the order')
     where order_shop_id = p_order_shop_id;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role,
                                     event, from_state, to_state, note)
    values (v_shop.order_id, p_order_shop_id, auth.uid(), public.my_role(),
            'payment_refund_recorded', v_shop.payment_status, 'refunded',
            'shop left the order');
end $$;

revoke all on function public._refund_shop_payment(uuid) from public;

-- ============================================================
-- ٢. _order_advance: المحل المرفوض بقى مش بيعطّل الطلب
-- ============================================================
create or replace function public._order_advance(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_status   text;
    v_pending  integer;
    v_left     integer;
    v_notready integer;
begin
    select status into v_status from public.orders where id = p_order_id for update;
    if not found then return; end if;

    if v_status = 'placed' then
        select count(*) filter (where status = 'pending'),
               count(*) filter (where status not in ('dropped', 'rejected'))
          into v_pending, v_left
          from public.order_shops where order_id = p_order_id;

        if v_left = 0 then
            perform public._system_cancel_order(p_order_id, 'no shops left in the basket');
        elsif v_pending = 0 then
            update public.orders
               set status = 'confirmed', updated_at = now()
             where id = p_order_id and status = 'placed';
            insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
            values (p_order_id, auth.uid(), 'system', 'order_confirmed', 'placed', 'confirmed',
                    'auto: every remaining shop accepted');
        end if;

    elsif v_status = 'confirmed' then
        select count(*) into v_notready from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected', 'ready');
        if v_notready = 0 then
            update public.orders
               set status = 'ready', ready_at = now(), updated_at = now()
             where id = p_order_id and status = 'confirmed';
            insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
            values (p_order_id, auth.uid(), 'system', 'order_ready', 'confirmed', 'ready',
                    'auto: every remaining shop ready');
        end if;
    end if;
end $$;

revoke all on function public._order_advance(uuid) from public;

-- ============================================================
-- ٣. order_shop_transition: رفض أو شيل محل بيعيد حساب السلة
-- ============================================================
create or replace function public.order_shop_transition(
    p_order_shop_id uuid,
    p_target text,
    p_note text default null)
returns public.order_shops
language plpgsql security definer set search_path = public, pg_temp
as $$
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

    v_member   := public.is_shop_member(v_shop.shop_id);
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
end $$;

-- ============================================================
-- ٤. order_transition: نفس القواعد، والمحل المرفوض مش بيوقف التسليم
-- ============================================================
create or replace function public.order_transition(
    p_order_id uuid,
    p_target text,
    p_note text default null,
    p_code text default null,
    p_courier_id uuid default null)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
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
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.status = p_target then raise exception 'ORDER_ALREADY_%', p_target; end if;
    if v_order.status in ('delivered', 'cancelled', 'failed') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    v_customer := (v_order.customer_id = v_actor);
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
        if v_order.status <> 'assigned' then raise exception 'BAD_FROM_%', v_order.status; end if;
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
            if p_code is null or p_code <> v_order.delivery_code then
                raise exception 'WRONG_DELIVERY_CODE';
            end if;
        else
            raise exception 'NOT_ALLOWED';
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

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $$;

-- ============================================================
-- ٥. payment_collect_cash: المحلات اللي خرجت من السلة مش محسوبة
-- ============================================================
create or replace function public.payment_collect_cash(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_shop  record;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if not (public.my_role() = 'ops' or v_order.courier_id = auth.uid()) then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;
    if v_order.status not in ('picking_up', 'delivering') then
        raise exception 'ORDER_NOT_IN_DELIVERY_%', v_order.status;
    end if;

    for v_shop in
        select * from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected')
           and payment_method = 'cash'
    loop
        update public.order_shops set payment_status = 'cash_collected'
         where id = v_shop.id;
        insert into public.cash_ledger (order_id, order_shop_id, shop_id, courier_id, kind, amount_cents)
        values (p_order_id, v_shop.id, v_shop.shop_id, v_order.courier_id,
                'courier_collected_customer', v_shop.subtotal_cents)
        on conflict do nothing;
        insert into public.payments (order_id, order_shop_id, method, status, amount_cents)
        values (p_order_id, v_shop.id, 'cash', 'cash_collected', v_shop.subtotal_cents)
        on conflict (order_shop_id) do update set status = 'cash_collected';
    end loop;

    insert into public.cash_ledger (order_id, courier_id, kind, amount_cents)
    values (p_order_id, v_order.courier_id, 'courier_delivery_earning', v_order.delivery_fee_cents)
    on conflict do nothing;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), public.my_role(), 'cash_collected',
            'collected from customer');
end $$;

-- ============================================================
-- ٦. المندوب: السلة كاملة قبل القبول، وبعد القبول
-- ============================================================
-- دالة واحدة بتبني شكل السلة: كل محطة بترتيبها، أصنافها، طريقة دفعها،
-- وعنوان التسليم. مسموحة للمندوب لو السلة جاهزة وبيشوفها قبل ما يقبل،
-- أو لو السلة بتاعته هو.
create or replace function public.courier_basket(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_mine  boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    v_mine := coalesce(v_order.courier_id = auth.uid(), false);
    if not v_mine and v_order.status <> 'ready' then
        raise exception 'ORDER_NOT_AVAILABLE';
    end if;

    return jsonb_build_object(
        'order_id', v_order.id,
        'code', v_order.code,
        'status', v_order.status,
        'mine', v_mine,
        'shops_count', v_order.shops_count,
        'straight_km', v_order.straight_km,
        'chargeable_km', v_order.chargeable_km,
        'delivery_fee_cents', v_order.delivery_fee_cents,
        'basket_total_cents', v_order.basket_total_cents,
        'total_cents', v_order.total_cents,
        'payment_mode', v_order.payment_mode,
        'cash_basket_cents', case when v_order.payment_mode = 'cash'
                                  then v_order.basket_total_cents else 0 end,
        'ready_at', v_order.ready_at,
        'assigned_at', v_order.assigned_at,
        'dropoff', jsonb_build_object(
            'address', v_order.delivery_address_text,
            'lat', v_order.delivery_lat,
            'lng', v_order.delivery_lng,
            'notes', v_order.delivery_notes),
        'shops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_shop_id', os.id,
                       'shop_id', s.id,
                       'position', os.position,
                       'name', s.name,
                       'address', s.address_text,
                       'phone', s.phone,
                       'lat', s.lat,
                       'lng', s.lng,
                       'status', os.status,
                       'subtotal_cents', os.subtotal_cents,
                       'payment_method', os.payment_method,
                       'payment_status', os.payment_status,
                       'wallet_number', os.wallet_number_snapshot,
                       'picked_up_at', os.picked_up_at,
                       'items', coalesce((
                           select jsonb_agg(jsonb_build_object(
                                      'name', oi.name,
                                      'quantity', oi.quantity,
                                      'line_total_cents', oi.line_total_cents,
                                      'note', oi.note) order by oi.created_at)
                             from public.order_items oi
                            where oi.order_shop_id = os.id), '[]'::jsonb))
                   order by os.position)
              from public.order_shops os
              join public.shops s on s.id = os.shop_id
             where os.order_id = v_order.id
               and os.status not in ('dropped', 'rejected')), '[]'::jsonb));
end $$;

-- كل السلال الجاهزة اللي المندوب المتاح يقدر يشوفها
create or replace function public.courier_basket_feed()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_available boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    select is_available into v_available from public.couriers where profile_id = auth.uid();
    if coalesce(v_available, false) is not true then return '[]'::jsonb; end if;

    return coalesce((
        select jsonb_agg(public.courier_basket(o.id) order by o.ready_at)
          from public.orders o
         where o.status = 'ready'
           and not exists (select 1 from public.order_offers f
                            where f.order_id = o.id
                              and f.courier_id = auth.uid()
                              and f.response = 'rejected')
    ), '[]'::jsonb);
end $$;


-- قبول السلة كلها مرة واحدة: بيعمل عرض للمندوب لو مش موجود وبعدها accept_offer
-- (اللي بيتحقق من السعة، وحد السلال، وسقف الكاش).
create or replace function public.courier_claim_basket(p_order_id uuid)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_offer_id uuid;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    if not exists (select 1 from public.orders where id = p_order_id and status = 'ready') then
        raise exception 'ORDER_NOT_READY';
    end if;

    insert into public.order_offers (order_id, courier_id, stops_count, cash_basket_cents,
                                     offered_at, expires_at)
    select o.id, auth.uid(), o.shops_count,
           case when o.payment_mode = 'cash' then o.basket_total_cents else 0 end,
           now(), now() + interval '120 seconds'
      from public.orders o
     where o.id = p_order_id
    on conflict (order_id, courier_id) do update
        set offered_at = now(),
            expires_at = now() + interval '120 seconds',
            response = null,
            responded_at = null,
            stops_count = excluded.stops_count,
            cash_basket_cents = excluded.cash_basket_cents;

    select id into v_offer_id from public.order_offers
     where order_id = p_order_id and courier_id = auth.uid();

    return public.accept_offer(v_offer_id);
end $$;

create or replace function public.courier_reject_basket(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    insert into public.order_offers (order_id, courier_id, stops_count, cash_basket_cents,
                                     offered_at, expires_at, response, responded_at)
    select o.id, auth.uid(), o.shops_count, 0, now(), now(), 'rejected', now()
      from public.orders o
     where o.id = p_order_id
    on conflict (order_id, courier_id) do update
        set response = 'rejected', responded_at = now();
end $$;

-- أرباح المندوب وحالة الكاش
create or replace function public.courier_wallet()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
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
        'deliveries_total', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'),
        'deliveries_today', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'
                                and delivered_at >= date_trunc('day', now())),
        'earning_open_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                where courier_id = auth.uid()
                                  and kind = 'courier_delivery_earning' and status = 'open'),
        'earning_settled_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                   where courier_id = auth.uid()
                                     and kind = 'courier_delivery_earning' and status = 'settled'),
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()),
        'cash_limit_cents', coalesce(v_zone.courier_cash_limit_cents, 0),
        'capacity_stops', public.courier_capacity_stops(auth.uid()),
        'active_stops', public.courier_active_stops(auth.uid()));
end $$;

-- المندوب بيعمل صفّه بنفسه مرة واحدة. السياسة على الجدول زي ما هي
-- (ops بس اللي بيكتب)، والصف بيتعمل من جوه دالة محمية بشرط الدور.
create or replace function public.courier_register()
returns public.couriers
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_row public.couriers;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    insert into public.couriers (profile_id) values (auth.uid())
    on conflict (profile_id) do nothing;

    select * into v_row from public.couriers where profile_id = auth.uid();
    return v_row;
end $$;

revoke all on function public.courier_register() from public;
revoke all on function public.courier_basket(uuid) from public;
revoke all on function public.courier_basket_feed() from public;
revoke all on function public.courier_claim_basket(uuid) from public;
revoke all on function public.courier_reject_basket(uuid) from public;
revoke all on function public.courier_wallet() from public;

grant execute on function public.courier_register() to authenticated;
grant execute on function public.courier_basket(uuid) to authenticated;
grant execute on function public.courier_basket_feed() to authenticated;
grant execute on function public.courier_claim_basket(uuid) to authenticated;
grant execute on function public.courier_reject_basket(uuid) to authenticated;
grant execute on function public.courier_wallet() to authenticated;

notify pgrst, 'reload schema';
