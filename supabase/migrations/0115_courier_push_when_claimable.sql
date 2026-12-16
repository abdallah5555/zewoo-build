-- 0115: البوش بتاع المناديب يطلع لما الأوردر يتاخد فعلاً، مش قبل كده.
--
-- 0114 قفل courier_claim_basket على أوردر المحل لحد ما المحل يخلصه، لكن
-- _notify_couriers_new_order لسه بتضرب لكل المناديب لحظة ما العميل يطلب،
-- والمحل لسه ما قبلش. يعني المندوب بياخد إشعار "أوردر جديد" ويفتحه يلاقي
-- أوردر ما ينفعش ياخده. الإشعار لازم يطلع في نفس اللحظة اللي الأوردر يبقى
-- فيها في القايمة، بنفس الشرط بالظبط.
--
-- الشرط بقى في مكان واحد: courier_order_claimable(). القايمة والكليم والبوش
-- كلهم بيقروا منه، فمستحيل يختلفوا. أوردر المحل بيتبعت لما المحل يعلّمه
-- جاهز، وأوردر buy-for-me/parcel بيتبعت وقت الطلب لأنه مالوش محل يستنى.

begin;

-- الشرط الوحيد: الأوردر ده يتاخد دلوقتي ولا لأ.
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
           and not exists (
                select 1 from public.order_shops os
                 where os.order_id = o.id
                   and os.shop_id is not null
                   and os.status not in ('ready', 'picked_up'))
    );
$$;
revoke all on function public.courier_order_claimable(uuid) from public, anon, authenticated;

-- البوش نفسه في دالة واحدة، عشان الإدراج والجاهزية يبعتوا نفس الحاجة.
create or replace function public._push_couriers_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_order    public.orders;
    v_ids      uuid[];
    v_messages jsonb;
begin
    if not public.courier_order_claimable(p_order_id) then return; end if;

    select * into v_order from public.orders where id = p_order_id;

    select array_agg(profile_id) into v_ids
      from public.couriers
     where review_status = 'approved' and not is_suspended;
    if v_ids is null or array_length(v_ids, 1) is null then return; end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', 'أوردر جديد في المنطقة',
               'body', format('#%s · %s جنيه ليك', v_order.code, v_order.delivery_fee_cents / 100),
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('order_id', v_order.id)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = any(v_ids)
       and t.token like 'Expo%';
    if v_messages is null then return; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
end $$;
revoke all on function public._push_couriers_order(uuid) from public, anon, authenticated;

-- أوردر جديد: buy-for-me و parcel يتاخدوا على طول، فالبوش وقت الطلب.
-- أوردر المحل بيستنى _notify_couriers_ready تحت.
create or replace function public._notify_couriers_new_order()
returns trigger
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
begin
    if new.status <> 'placed' then return null; end if;
    if new.kind = 'shop' then return null; end if;
    perform public._push_couriers_order(new.id);
    return null;
exception
    when others then return null;
end $$;

-- المحل خلّص: دلوقتي بس الأوردر بقى في القايمة، فدلوقتي بس البوش.
create or replace function public._notify_couriers_ready()
returns trigger
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
begin
    perform public._push_couriers_order(new.id);
    return null;
exception
    when others then return null;
end $$;

drop trigger if exists orders_courier_push_ready on public.orders;
create trigger orders_courier_push_ready
    after update of status on public.orders
    for each row
    when (new.status = 'ready' and old.status is distinct from 'ready')
    execute function public._notify_couriers_ready();

-- الكليم بيستخدم نفس الشرط، مش نسخة تانية منه.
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

    -- الباسكت اللي المحل خلّصه بيتحول 'assigned' وقت ما المندوب ياخده،
    -- عشان السحب من المحل (order_shop_pickup) يبقى مسموح من غير خطوة زيادة.
    if exists (select 1 from public.order_shops os
                where os.order_id = p_order_id and os.shop_id is not null) then
        update public.orders set status = 'assigned', updated_at = now()
         where id = p_order_id and status in ('placed', 'confirmed', 'ready');
        insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state)
        values (p_order_id, auth.uid(), 'courier', 'order_assigned', v_order.status, 'assigned');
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

    perform public._notify('status', p_order_id, 'assigned');

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $function$;

-- القايمة بتوري نفس المجموعة اللي البوش بيتبعت عليها.
create or replace function public.courier_basket_feed()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_approved boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select (review_status = 'approved' and not is_suspended) into v_approved
      from public.couriers where profile_id = auth.uid();
    if coalesce(v_approved, false) is not true then return '[]'::jsonb; end if;

    perform public.dispatch_sweep(4);

    return coalesce((
        select jsonb_agg(public.courier_basket(o.id) order by o.needs_help desc, o.placed_at)
          from public.orders o
         where public.courier_order_claimable(o.id)
           and not exists (select 1 from public.order_offers f
                            where f.order_id = o.id
                              and f.courier_id = auth.uid()
                              and f.response = 'rejected')
    ), '[]'::jsonb);
end $function$;

notify pgrst, 'reload schema';
commit;
