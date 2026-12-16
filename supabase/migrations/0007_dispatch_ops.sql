-- ============================================================
-- ٠٠٠٧ — التوزيع (dispatch) ولوحة التشغيل
-- ============================================================
-- قاعدة التوزيع اللي بنمشي عليها:
-- ١. السلة الجاهزة بتتعرض على كل المناديب المتاحين في نفس اللحظة (feed)،
--    والأقدم والأولى بالمساعدة بتظهر الأول.
-- ٢. أول مندوب يقبل، بياخدها. الداتابيز هي اللي بتحكم: عدد المحطات،
--    حد السلال متعددة المحلات، وسقف الكاش — كله جوه الدالة، مش في الموبايل.
-- ٣. لو محدش خدها في ٤ دقايق، dispatch_sweep بتحطلها needs_help عشان
--    تطلع فوق في لوحة التشغيل. العلم مش قفل: لسه أي مندوب يقدر ياخدها.
-- ٤. الـops يقدر يسند سلة لمندوب بالاسم، ويلغي أوردر، ويصفّي كاش مندوب.
-- كل ده دوال محمية، والسياسات على الجداول زي ما هي.

-- ============================================================
-- ١. مسحة التوزيع: سلة جاهزة من غير مندوب بقالها شوية
-- p_minutes = 0 معناها «علّم على كل اللي مستني دلوقتي» (للـops)
-- ============================================================
create or replace function public.dispatch_sweep(p_minutes integer default 4)
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_row   record;
    v_count integer := 0;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if p_minutes is null or p_minutes < 0 or p_minutes > 60 then
        raise exception 'BAD_MINUTES';
    end if;

    for v_row in
        select id from public.orders
         where status = 'ready'
           and courier_id is null
           and needs_help = false
           and ready_at is not null
           and ready_at < now() - make_interval(mins => p_minutes)
         for update
    loop
        update public.orders
           set needs_help = true, needs_help_at = now(), updated_at = now()
         where id = v_row.id;
        insert into public.order_events (order_id, actor_id, actor_role, event, note)
        values (v_row.id, auth.uid(), 'system', 'needs_help',
                format('no courier took it in %s minutes', p_minutes));
        v_count := v_count + 1;
    end loop;

    return v_count;
end $$;

revoke all on function public.dispatch_sweep(integer) from public;
grant execute on function public.dispatch_sweep(integer) to authenticated;

-- ============================================================
-- ٢. قائمة المناديب: أقدم سلة الأول، واللي محتاجة مساعدة قبلها
-- ============================================================
create or replace function public.courier_basket_feed()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_available boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    select is_available into v_available from public.couriers where profile_id = auth.uid();
    if coalesce(v_available, false) is not true then return '[]'::jsonb; end if;

    -- أي مندوب بيفتح القائمة بيشغّل المسحة، فمفيش حاجة محتاجة cron
    perform public.dispatch_sweep(4);

    return coalesce((
        select jsonb_agg(public.courier_basket(o.id) order by o.needs_help desc, o.ready_at)
          from public.orders o
         where o.status = 'ready'
           and not exists (select 1 from public.order_offers f
                            where f.order_id = o.id
                              and f.courier_id = auth.uid()
                              and f.response = 'rejected')
    ), '[]'::jsonb);
end $$;

-- ============================================================
-- ٣. لوحة التشغيل: صورة واحدة فيها كل اللي الـops محتاجه
-- ============================================================
create or replace function public.ops_board()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_today timestamptz := date_trunc('day', now());
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    perform public.dispatch_sweep(4);

    return jsonb_build_object(
        'counts', jsonb_build_object(
            'placed',      (select count(*) from public.orders where status = 'placed'),
            'confirmed',   (select count(*) from public.orders where status = 'confirmed'),
            'ready',       (select count(*) from public.orders where status = 'ready'),
            'on_the_road', (select count(*) from public.orders
                             where status in ('assigned', 'picking_up', 'delivering')),
            'needs_help',  (select count(*) from public.orders
                             where needs_help and status not in ('delivered', 'cancelled', 'failed')),
            'delivered_today', (select count(*) from public.orders
                                 where status = 'delivered' and delivered_at >= v_today)),
        'money', jsonb_build_object(
            'cash_in_hand_cents', (select coalesce(sum(case when kind = 'courier_paid_shop' then amount_cents
                                                            when kind = 'courier_collected_customer' then -amount_cents
                                                            else 0 end), 0)
                                    from public.cash_ledger where status = 'open'),
            'earnings_today_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                      where kind = 'courier_delivery_earning' and created_at >= v_today)),
        'ready', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_id', o.id,
                       'code', o.code,
                       'shops_count', o.shops_count,
                       'delivery_fee_cents', o.delivery_fee_cents,
                       'total_cents', o.total_cents,
                       'payment_mode', o.payment_mode,
                       'dropoff_address', o.delivery_address_text,
                       'needs_help', o.needs_help,
                       'waiting_minutes', greatest(0, floor(extract(epoch from (now() - o.ready_at)) / 60)::int))
                   order by o.needs_help desc, o.ready_at)
              from public.orders o
             where o.status = 'ready'), '[]'::jsonb),
        'on_the_road', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_id', o.id,
                       'code', o.code,
                       'status', o.status,
                       'shops_count', o.shops_count,
                       'delivery_fee_cents', o.delivery_fee_cents,
                       'dropoff_address', o.delivery_address_text,
                       'courier_name', (select p.full_name from public.profiles p where p.id = o.courier_id),
                       'needs_help', o.needs_help)
                   order by o.assigned_at desc nulls last)
              from public.orders o
             where o.status in ('assigned', 'picking_up', 'delivering')), '[]'::jsonb),
        'couriers', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'profile_id', c.profile_id,
                       'name', coalesce(p.full_name, p.role),
                       'is_available', c.is_available,
                       'active_stops', public.courier_active_stops(c.profile_id),
                       'capacity_stops', public.courier_capacity_stops(c.profile_id),
                       'cash_in_hand_cents', public.courier_open_cash_cents(c.profile_id),
                       'rating_avg', c.rating_avg,
                       'deliveries_today', (select count(*) from public.orders o
                                             where o.courier_id = c.profile_id
                                               and o.status = 'delivered'
                                               and o.delivered_at >= v_today))
                   order by c.is_available desc, c.profile_id)
              from public.couriers c
              join public.profiles p on p.id = c.profile_id), '[]'::jsonb),
        'shops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'shop_id', s.id,
                       'name', s.name,
                       'is_open', s.is_open,
                       'waiting_orders', (select count(*) from public.order_shops os
                                           where os.shop_id = s.id
                                             and os.status in ('pending', 'accepted', 'preparing')))
                   order by s.name)
              from public.shops s), '[]'::jsonb));
end $$;

revoke all on function public.ops_board() from public;
grant execute on function public.ops_board() to authenticated;

-- ============================================================
-- ٤. إجراءات الـops
-- ============================================================
-- إسناد سلة لمندوب بالاسم. الـops بيقدر يتخطى حد المحطات، لكن سقف الكاش
-- بيفضل شغال: الفلوس ما بتمشيش بالمجاملة.
create or replace function public.ops_assign_order(p_order_id uuid, p_courier_id uuid)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_zone  public.zones;
    v_cap   integer;
    v_stops integer;
    v_cash  integer;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    if p_courier_id is null then raise exception 'COURIER_REQUIRED'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.status <> 'ready' then raise exception 'ORDER_NOT_READY_%', v_order.status; end if;
    if not exists (select 1 from public.profiles
                    where id = p_courier_id and role = 'courier') then
        raise exception 'NOT_A_COURIER';
    end if;
    if not exists (select 1 from public.couriers where profile_id = p_courier_id) then
        raise exception 'COURIER_NOT_FOUND';
    end if;

    if v_order.payment_mode = 'cash' then
        select * into v_zone from public.zones where id = v_order.zone_id;
        v_cash := public.courier_open_cash_cents(p_courier_id);
        if v_cash + v_order.basket_total_cents > v_zone.courier_cash_limit_cents then
            raise exception 'CASH_LIMIT_REACHED open=% basket=%', v_cash, v_order.basket_total_cents;
        end if;
    end if;

    v_cap   := public.courier_capacity_stops(p_courier_id);
    v_stops := public.courier_active_stops(p_courier_id);

    -- عرض مقبول للمندوب عشان السجلات تفضل متسقة مع مسار القبول العادي
    insert into public.order_offers (order_id, courier_id, stops_count, cash_basket_cents,
                                     offered_at, expires_at, response, responded_at)
    values (p_order_id, p_courier_id, v_order.shops_count,
            case when v_order.payment_mode = 'cash' then v_order.basket_total_cents else 0 end,
            now(), now(), 'accepted', now())
    on conflict (order_id, courier_id) do update
        set response = 'accepted', responded_at = now();

    update public.orders
       set status = 'assigned',
           courier_id = p_courier_id, assigned_at = now(), needs_help = false,
           needs_help_at = null, updated_at = now()
     where id = p_order_id;

    update public.couriers set first_order_at = coalesce(first_order_at, now())
     where profile_id = p_courier_id;

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, auth.uid(), 'ops', 'order_assigned', 'ready', 'assigned',
            case when v_stops + v_order.shops_count > v_cap
                 then format('ops assignment over capacity: %s+%s > %s', v_stops, v_order.shops_count, v_cap)
                 else 'ops assignment' end);

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $$;

revoke all on function public.ops_assign_order(uuid, uuid) from public;
grant execute on function public.ops_assign_order(uuid, uuid) to authenticated;

create or replace function public.ops_cancel_order(p_order_id uuid, p_note text)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    if p_note is null or length(btrim(p_note)) = 0 then raise exception 'NOTE_REQUIRED'; end if;
    return public.order_transition(p_order_id, 'cancelled', p_note);
end $$;

revoke all on function public.ops_cancel_order(uuid, text) from public;
grant execute on function public.ops_cancel_order(uuid, text) to authenticated;

create or replace function public.ops_clear_needs_help(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    update public.orders
       set needs_help = false, needs_help_at = null, updated_at = now()
     where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'ops', 'needs_help_cleared', 'seen by ops');
end $$;

revoke all on function public.ops_clear_needs_help(uuid) from public;
grant execute on function public.ops_clear_needs_help(uuid) to authenticated;

-- تصفية كاش المندوب: كل القيود المفتوحة بقت مسددة
create or replace function public.ops_settle_courier_cash(p_courier_id uuid)
returns bigint
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_total bigint;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    select coalesce(sum(case when kind = 'courier_paid_shop' then amount_cents
                             when kind = 'courier_collected_customer' then -amount_cents
                             else 0 end), 0)
      into v_total
      from public.cash_ledger
     where courier_id = p_courier_id and status = 'open';

    update public.cash_ledger
       set status = 'settled', settled_at = now(), settled_by = auth.uid()
     where courier_id = p_courier_id and status = 'open';

    return v_total;
end $$;

revoke all on function public.ops_settle_courier_cash(uuid) from public;
grant execute on function public.ops_settle_courier_cash(uuid) to authenticated;

create or replace function public.ops_set_shop_open(p_shop_id uuid, p_open boolean)
returns public.shops
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop public.shops;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    update public.shops set is_open = p_open, updated_at = now()
     where id = p_shop_id
    returning * into v_shop;
    if not found then raise exception 'SHOP_NOT_FOUND'; end if;
    return v_shop;
end $$;

revoke all on function public.ops_set_shop_open(uuid, boolean) from public;
grant execute on function public.ops_set_shop_open(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
