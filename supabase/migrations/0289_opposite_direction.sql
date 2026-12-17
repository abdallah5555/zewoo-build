-- 0289_opposite_direction.sql
-- حارس الاتجاه المتضاد وقت الإسناد (مش على شاشة المندوب).
--
-- شرطين من main (17 ديسمبر 10:44):
-- (١) مندوب معندوش ولا أوردر شغال ما يتقفلش أبدًا — الحارس بيتخطى بالكامل.
-- (٢) الأوردر ما يفضلش معلق: الحارس بيسقط بعد ٤ دقايق من إنشاء الأوردر،
--     فالمخرج إن أي مندوب يقدر ياخده بعد كده ولو في الاتجاه العكسي.
--
-- الاتجاه = من آخر موقع معروف للمندوب (courier_locations) لأقرب محل في
-- الأوردر. مسافة خط مستقيم، مفيش API طرق. لو مفيش موقع أو مفيش إحداثيات
-- محل، الحارس ما بيشتغلش (ما نمنعش حد على بيانات ناقصة).
--
-- مفيش أي تغيير على orders أو cash_ledger غير نفس الإسناد اللي كان بيحصل.

CREATE OR REPLACE FUNCTION public.courier_claim_basket(p_order_id uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order   public.orders;
    v_zone    public.zones;
    v_cap     integer;
    v_stops   integer;
    v_baskets integer;
    v_cash    integer;
    v_holding integer;
    -- اتجاه: من آخر موقع معروف للمندوب لمحل الأوردر.
    v_active_orders integer;
    v_my_bearing    double precision;
    v_new_bearing   double precision;
    v_diff          double precision;
    v_old_enough    boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if v_order.customer_id = auth.uid() then
        raise exception 'CANNOT_TAKE_YOUR_OWN_ORDER';
    end if;
    if v_order.courier_id is not null then raise exception 'ORDER_ALREADY_TAKEN'; end if;
    -- مندوب تجريبي ما ياخدش أوردر عميل حقيقي، ومندوب حقيقي ما ياخدش أوردر تجريبي.
    if coalesce((select p.is_test from public.profiles p where p.id = v_order.customer_id), false)
       is distinct from coalesce((select p.is_test from public.profiles p where p.id = auth.uid()), false) then
        raise exception 'TEST_SCOPE_MISMATCH';
    end if;
    if exists (select 1 from public.order_offers f
                where f.order_id = p_order_id
                  and f.courier_id = auth.uid()
                  and f.response = 'rejected') then
        raise exception 'ALREADY_REJECTED_BY_YOU';
    end if;
    if v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_OPEN_%', v_order.status;
    end if;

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

    -- سقف الماسك: أوردرات المحل خلّصها والمندوب لسه ما استلمهاش. الأوردر اللي
    -- المحل لسه بيجهّزه مش بياخد مكان، عشان المندوب المستني يقدر ياخد رحلة تانية
    -- زي ما الشخص طلب.
    select count(*) into v_holding
      from public.orders o
     where o.courier_id = auth.uid()
       and o.status in ('assigned', 'ready')
       and not exists (select 1 from public.order_shops os
                        where os.order_id = o.id and os.picked_up_at is not null);
    if v_holding >= 2 then
        raise exception 'HOLDING_LIMIT_REACHED holding=%', v_holding;
    end if;

    if v_order.payment_mode = 'cash' then
        select * into v_zone from public.zones where id = v_order.zone_id;
        v_cash := public.courier_open_cash_cents(auth.uid());
        if v_cash + v_order.basket_total_cents > v_zone.courier_cash_limit_cents then
            raise exception 'CASH_LIMIT_REACHED open=% basket=%', v_cash, v_order.basket_total_cents;
        end if;
    end if;

    -- ── الاتجاه المتضاد (0289) ───────────────────────────────────────────
    -- الأوردر اللي في اتجاه عكس اللي المندوب ماشي فيه بيتحوّل لرحلة تانية
    -- ووقت أطول للعميل. الحارس ده بيشتغل وقت الإسناد، ومش على شاشة المندوب.
    --
    -- شرطين من main:
    -- (١) مندوب معندوش ولا أوردر شغال **ما يتقفلش أبدًا** — الشرط كله بيتخطى.
    -- (٢) الأوردر ما يفضلش معلق: الحارس بيسقط بعد ٤ دقايق من إنشاء الأوردر،
    --     فأي مندوب يقدر ياخده ولو في الاتجاه العكسي. ده المخرج.
    select count(*) into v_active_orders
      from public.orders o
     where o.courier_id = auth.uid()
       and o.status not in ('delivered', 'cancelled', 'failed');
    v_old_enough := v_order.created_at < now() - interval '4 minutes';

    if v_active_orders > 0 and not v_old_enough then
        select degrees(atan2(
                 (select sp.lng - cl.lng from public.shops sp
                    join public.order_shops os on os.shop_id = sp.id
                    join public.courier_locations cl on cl.courier_id = auth.uid()
                   where os.order_id = o2.id and sp.lng is not null and sp.lat is not null
                   order by (power(sp.lat - cl.lat, 2) + power(sp.lng - cl.lng, 2)) limit 1),
                 (select sp.lat - cl.lat from public.shops sp
                    join public.order_shops os on os.shop_id = sp.id
                    join public.courier_locations cl on cl.courier_id = auth.uid()
                   where os.order_id = o2.id and sp.lng is not null and sp.lat is not null
                   order by (power(sp.lat - cl.lat, 2) + power(sp.lng - cl.lng, 2)) limit 1)))
          into v_my_bearing
          from public.orders o2
         where o2.courier_id = auth.uid()
           and o2.status not in ('delivered', 'cancelled', 'failed')
         order by o2.assigned_at nulls last
         limit 1;

        select degrees(atan2(
                 (select sp.lng - cl.lng from public.shops sp
                    join public.order_shops os on os.shop_id = sp.id
                    join public.courier_locations cl on cl.courier_id = auth.uid()
                   where os.order_id = p_order_id and sp.lng is not null and sp.lat is not null
                   order by (power(sp.lat - cl.lat, 2) + power(sp.lng - cl.lng, 2)) limit 1),
                 (select sp.lat - cl.lat from public.shops sp
                    join public.order_shops os on os.shop_id = sp.id
                    join public.courier_locations cl on cl.courier_id = auth.uid()
                   where os.order_id = p_order_id and sp.lng is not null and sp.lat is not null
                   order by (power(sp.lat - cl.lat, 2) + power(sp.lng - cl.lng, 2)) limit 1)))
          into v_new_bearing;

        if v_my_bearing is not null and v_new_bearing is not null then
            v_diff := abs(v_my_bearing - v_new_bearing);
            if v_diff > 180 then v_diff := 360 - v_diff; end if;
            if v_diff > 120 then
                raise exception 'OPPOSITE_DIRECTION diff=% active=%', round(v_diff), v_active_orders;
            end if;
        end if;
    end if;

    update public.orders
       set courier_id = auth.uid(), assigned_at = now(), updated_at = now()
     where id = p_order_id;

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

    if v_order.status <> 'assigned' then
        perform public._notify('status', p_order_id, 'assigned');
    end if;
    return v_order;
end $function$

