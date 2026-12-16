-- 0117: الأوردر بيتعرض للمندوب ويتاخد من أول ما العميل يطلبه.
--
-- 0114 كانت بتستنى المحل يخلّص قبل ما المندوب ياخد، وده غلط: المندوب بيوصل
-- بعد ما الأكل يبرد. العميل بيدفع عشان السرعة، فالأوردر لازم يبقى في القايمة
-- من لحظة الطلب. اللي ممنوع هو الاستلام من المحل قبل ما يبقى جاهز، مش الكليم.
--
-- الشرط بقى: courier_order_claimable() صحيحة من placed. القايمة والكليم
-- والبوش بيقروا منها كلهم. الاستلام (order_shop_pickup) لسه بيرفض لحد ما
-- stop المحل يبقى ready — ده اللي بيمنع المندوب ياخد الأكل قبل ما يتعمل.
--
-- والبوش بيرجع وقت الطلب زي الأول، وبنشيل بوش "بقى جاهز" اللي 0115 ضافته،
-- لأن _notify أصلاً بتبعت للمناديب المتاحين لما الأوردر يبقى ready.

begin;

create or replace function public.courier_order_claimable(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select exists (
        select 1
          from public.orders o
         where o.id = p_order_id
           and o.courier_id is null
           and o.status in ('placed', 'confirmed', 'ready')
    );
$$;
revoke all on function public.courier_order_claimable(uuid) from public, anon, authenticated;

-- أوردر جديد بيتبعت لكل المناديب وقت الطلب، محل أو buy-for-me، لأن ده وقت
-- ما يقدروا ياخدوه فعلاً.
create or replace function public._notify_couriers_new_order()
returns trigger
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
begin
    if new.status <> 'placed' then return null; end if;
    perform public._push_couriers_order(new.id);
    return null;
exception
    when others then return null;
end $$;

drop trigger if exists orders_courier_push_ready on public.orders;
drop function if exists public._notify_couriers_ready();

create or replace function public.courier_claim_basket(p_order_id uuid)
 returns orders
 language plpgsql
 security definer
 set search_path TO 'public', 'pg_temp'
as $function$
declare
    v_order   public.orders;
    v_zone    public.zones;
    v_cap     integer;
    v_stops   integer;
    v_baskets integer;
    v_cash    integer;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if v_order.customer_id = auth.uid() then
        raise exception 'CANNOT_TAKE_YOUR_OWN_ORDER';
    end if;
    if v_order.courier_id is not null then raise exception 'ORDER_ALREADY_TAKEN'; end if;
    if exists (select 1 from public.order_offers f
                where f.order_id = p_order_id
                  and f.courier_id = auth.uid()
                  and f.response = 'rejected') then
        raise exception 'ALREADY_REJECTED_BY_YOU';
    end if;
    if v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_OPEN_%', v_order.status;
    end if;

    -- أوردر محل حقيقي ما يتاخدش غير لما المحل يخلصه. الشرط نفسه اللي في
    -- القايمة والبوش، عشان اللي المندوب شايفه هو اللي ياخده.
    if not public.courier_order_claimable(p_order_id) then
        raise exception 'ORDER_NOT_READY_YET';
    end if;

    if not exists (select 1 from public.couriers
                    where profile_id = auth.uid() and review_status = 'approved' and not is_suspended) then
        raise exception 'COURIER_NOT_APPROVED';
    end if;

    v_cap   := public.courier_capacity_stops(auth.uid());
    v_stops := public.courier_active_stops(auth.uid());
    if v_stops + v_order.shops_count > v_cap then
        raise exception 'CAPACITY_EXCEEDED capacity=% active=%', v_cap, v_stops;
    end if;

    select count(*) into v_baskets from public.orders
     where courier_id = auth.uid()
       and status not in ('delivered', 'cancelled', 'failed')
       and shops_count > 1;
    if v_order.shops_count > 1 and v_baskets >= 2 then
        raise exception 'BASKET_LIMIT_REACHED';
    end if;

    if v_order.payment_mode = 'cash' then
        select * into v_zone from public.zones where id = v_order.zone_id;
        v_cash := public.courier_open_cash_cents(auth.uid());
        if v_cash + v_order.basket_total_cents > v_zone.courier_cash_limit_cents then
            raise exception 'CASH_LIMIT_REACHED open=% basket=%', v_cash, v_order.basket_total_cents;
        end if;
    end if;

    update public.orders
       set courier_id = auth.uid(), assigned_at = now(), updated_at = now()
     where id = p_order_id;

    -- لو الأوردر جاهز خلاص، خده يبقى 'assigned' على طول. لو المحل لسه بيجهّز،
    -- الأوردر بيفضل زي ما هو (placed/confirmed) والمندوب ماسكه بـ courier_id،
    -- ولما المحل يخلص _order_advance بتنقله 'assigned' لوحده. عشان ما نقولش
    -- للعميل إن المندوب جاي قبل ما المحل يقبل أصلاً.
    if v_order.status = 'ready' then
        update public.orders set status = 'assigned', updated_at = now()
         where id = p_order_id and status = 'ready';
        insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state)
        values (p_order_id, auth.uid(), 'courier', 'order_assigned', 'ready', 'assigned');
    end if;
    update public.couriers
       set first_order_at = coalesce(first_order_at, now())
     where profile_id = auth.uid();

    insert into public.order_offers (order_id, courier_id, stops_count, cash_basket_cents,
                                     offered_at, expires_at, response, responded_at)
    values (p_order_id, auth.uid(), v_order.shops_count,
            case when v_order.payment_mode = 'cash' then v_order.basket_total_cents else 0 end,
            now(), now() + interval '120 seconds', 'accepted', now())
    on conflict (order_id, courier_id) do update
        set response = 'accepted', responded_at = now(), offered_at = now();

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state)
    values (p_order_id, auth.uid(), 'courier', 'courier_took_order', v_order.status, v_order.status);

    select * into v_order from public.orders where id = p_order_id;

    -- أوردر المحل: تحديث الحالة لـ assigned بيشغّل orders_notify، والإشعار بيطلع
    -- من هناك. لو بعتنا هنا كمان، المندوب بياخد إشعارين على نفس الأوردر.
    -- أوردر buy-for-me حالته ما بتتغيرش وقت الكليم، فالإشعار بيطلع من هنا.
    if v_order.status <> 'assigned' then
        perform public._notify('status', p_order_id, 'assigned');
    end if;
    return v_order;
end $function$;

notify pgrst, 'reload schema';
commit;
