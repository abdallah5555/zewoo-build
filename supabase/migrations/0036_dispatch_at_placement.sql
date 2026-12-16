-- ============================================================
-- 0036 — التوزيع وقت إنشاء الأوردر
-- المندوب بيشوف الأوردر أول ما يتعمل ويقدر يقبله ساعتها. حالة الأوردر
-- بتفضل بإيد المحلات (placed -> confirmed -> ready)، والمندوب بيتسند على
-- الأوردر من غير ما يغيّر حالته. الاستلام مسموح لما الأوردر يبقى ready
-- وفيه مندوب مسنود. "assigned" بتفضل للاسناد اليدوي من التشغيل.
-- مفيش فلوس ولا دفتر كاش بيتغيروا هنا.
-- ============================================================

begin;

-- المحطات اللي في إيد المندوب بتتحسب بالاسناد، مش بالحالة
create or replace function public.courier_active_stops(p_profile_id uuid)
returns integer language sql stable security definer set search_path = public, pg_temp
as $$
    select coalesce(sum(o.shops_count), 0)::integer
    from public.orders o
    where o.courier_id = p_profile_id
      and o.status not in ('delivered', 'cancelled', 'failed')
$$;

-- القبول: اسناد من غير تغيير حالة
create or replace function public.courier_claim_basket(p_order_id uuid)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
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
    if v_order.courier_id is not null then raise exception 'ORDER_ALREADY_TAKEN'; end if;
    if v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_OPEN_%', v_order.status;
    end if;
    if not exists (select 1 from public.couriers
                    where profile_id = auth.uid() and review_status = 'approved') then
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
end $$;

revoke all on function public.courier_claim_basket(uuid) from public;
grant execute on function public.courier_claim_basket(uuid) to authenticated;

-- القائمة: من أول ما الأوردر يتعمل
create or replace function public.courier_basket_feed()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_approved boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select (review_status = 'approved') into v_approved
      from public.couriers where profile_id = auth.uid();
    if coalesce(v_approved, false) is not true then return '[]'::jsonb; end if;

    perform public.dispatch_sweep(4);

    return coalesce((
        select jsonb_agg(public.courier_basket(o.id) order by o.needs_help desc, o.placed_at)
          from public.orders o
         where o.status in ('placed', 'confirmed', 'ready')
           and o.courier_id is null
           and not exists (select 1 from public.order_offers f
                            where f.order_id = o.id
                              and f.courier_id = auth.uid()
                              and f.response = 'rejected')
    ), '[]'::jsonb);
end $$;

revoke all on function public.courier_basket_feed() from public;
grant execute on function public.courier_basket_feed() to authenticated;

-- الباسكت: المندوب يشوفه قبل ما يقبل، من غير حالة تحضير المحلات
alter function public.courier_basket(uuid) rename to courier_basket_old;
revoke all on function public.courier_basket_old(uuid) from public;
revoke all on function public.courier_basket_old(uuid) from authenticated;

do $$
declare v text; n text;
begin
    v := pg_get_functiondef('public.courier_basket_old(uuid)'::regprocedure);
    n := replace(v, 'v_order.status <> ''ready''',
                    'v_order.status not in (''placed'', ''confirmed'', ''ready'')');
    if n = v then raise exception 'courier_basket_old: status gate not found'; end if;
    execute n;
end $$;

create or replace function public.courier_basket(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v       jsonb;
    v_mine  boolean;
    v_stops jsonb;
begin
    v := public.courier_basket_old(p_order_id);
    if v is null then return null; end if;

    v_mine := coalesce((v->>'mine')::boolean, false);
    if v_mine then return v; end if;

    v := jsonb_set(v, '{status}', '"placed"');
    v := jsonb_set(v, '{ready_at}', 'null');

    select jsonb_agg(s || jsonb_build_object('status', null, 'picked_up_at', null))
      into v_stops
      from jsonb_array_elements(coalesce(v->'shops', '[]'::jsonb)) s;

    return jsonb_set(v, '{shops}', coalesce(v_stops, '[]'::jsonb));
end $$;

revoke all on function public.courier_basket(uuid) from public;
grant execute on function public.courier_basket(uuid) to authenticated;

-- الاستلام: من ready كمان لما فيه مندوب مسنود
do $$
declare v text; n text;
begin
    v := pg_get_functiondef('public.order_transition(uuid, text, text, text, uuid)'::regprocedure);
    n := replace(v, 'if v_order.status <> ''assigned'' then raise exception ''BAD_FROM_%'', v_order.status; end if;',
                    'if v_order.status not in (''assigned'', ''ready'') then raise exception ''BAD_FROM_%'', v_order.status; end if;');
    if n = v then raise exception 'order_transition: picking_up gate not found'; end if;
    execute n;
end $$;

do $$
declare v text; n text;
begin
    v := pg_get_functiondef('public.order_shop_pickup(uuid)'::regprocedure);
    n := replace(v, 'if v_order.status not in (''assigned'',''picking_up'') then',
                    'if v_order.status not in (''assigned'',''picking_up'',''ready'') then');
    if n = v then raise exception 'pickup: gate not found'; end if;
    n := replace(n, 'if v_order.status = ''assigned'' then',
                    'if v_order.status in (''assigned'',''ready'') then');
    if n = v then raise exception 'pickup: transition not found'; end if;
    execute n;
end $$;

-- إشعار المناديب وقت إنشاء الأوردر
create or replace function public._notify_couriers_new_order()
returns trigger
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_ids      uuid[];
    v_messages jsonb;
begin
    if new.status <> 'placed' then return null; end if;

    select array_agg(profile_id) into v_ids
      from public.couriers
     where review_status = 'approved';
    if v_ids is null or array_length(v_ids, 1) is null then return null; end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', 'أوردر جديد في المنطقة',
               'body', format('#%s · %s جنيه ليك', new.code, new.delivery_fee_cents / 100),
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('order_id', new.id)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = any(v_ids)
       and t.token like 'Expo%';
    if v_messages is null then return null; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
    return null;
exception
    when others then
        return null;
end $$;

revoke all on function public._notify_couriers_new_order() from public;

drop trigger if exists orders_new_courier_push on public.orders;
create trigger orders_new_courier_push
    after insert on public.orders
    for each row execute function public._notify_couriers_new_order();

notify pgrst, 'reload schema';

commit;
