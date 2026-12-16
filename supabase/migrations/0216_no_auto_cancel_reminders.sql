-- 0216: مفيش أوردر بيتلغي لوحده. التذكير والوصول لبعض بدل الإلغاء.
--
-- القرار (١٥ ديسمبر ١٨:٠٠، صاحب التطبيق): «مفيش حاجه تتلغي لوحدها»، والناس
-- تتكلم مع بعض وتستعجل بعض، وسبب التأخير يتكتب على الأوردر. والمندوب اللي
-- مستني محل يقدر ياخد رحلات تانية في الوقت ده.
--
-- اللي بيتغيّر هنا:
--   ١) تلاتة أعمدة على orders: سبب التأخير، وقته، ووقت آخر تذكير.
--   ٢) _order_age_reminders: بتقرا الأوردرات اللي قعدت زيادة عن مهلة حالتها،
--      بتكتب سبب التأخير، وبتبعت تذكير للأطراف المعنية. مش بتلغي أي حاجة.
--   ٣) _close_stale_orders: نفس الاسم ونفس التوقيع، بس بقت تنادي التذكيرات.
--      أي حد لسه بيناديها (أو كورن قديم) مش هيقدر يلغي أوردر من خلالها.
--   ٤) courier_claim_basket: الأوردر اللي لسه مستني المحل ما بياخدش مكان من
--      سقف «الأوردرات اللي في إيد المندوب»، فالمندوب يقدر ياخد رحلات تانية وهو
--      مستني.
--   ٥) _system_cancel_order بتتشال من إيد المستخدمين العاديين: مسار الإدارة بس.
--   ٦) كورن جديد كل ٥ دقايق بيشغّل التذكيرات.
--
-- مفيش صف بيتلمس، ومفيش عمود بيتشال، ومفيش دالة بتتشال.

-- ── ١) الأعمدة ──────────────────────────────────────────────────────────────
alter table public.orders
  add column if not exists delay_reason      text,
  add column if not exists delay_reason_at   timestamptz,
  add column if not exists delay_reminded_at timestamptz;

comment on column public.orders.delay_reason is
  'ليه الأوردر اتأخر، مكتوب أول مرة اتأخر وبيفضل زي ما هو. الأوردر ما بيتلغي لوحده.';
comment on column public.orders.delay_reminded_at is
  'آخر مرة اتبعت فيها تذكير على التأخير، عشان التذكيرات ما تبقاش كل دقيقة.';

-- ── ٢) سبب التأخير: أول سبب هو الحقيقي ──────────────────────────────────────
create or replace function public._order_delay(p_order_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    update public.orders
       set delay_reason = coalesce(nullif(btrim(delay_reason), ''), nullif(btrim(p_reason), '')),
           delay_reason_at = coalesce(delay_reason_at, now()),
           updated_at = now()
     where id = p_order_id
       and (delay_reason is null or btrim(delay_reason) = '');
end $function$;

revoke all on function public._order_delay(uuid, text) from public;
revoke all on function public._order_delay(uuid, text) from anon;
revoke all on function public._order_delay(uuid, text) from authenticated;

-- ── ٣) تذكير للمحل ─────────────────────────────────────────────────────────
-- كل أعضاء المحل اللي ليهم إشعار مسموح، مش صف واحد.
create or replace function public._push_shop(
    p_shop_id uuid,
    p_title text,
    p_body text,
    p_order_id uuid
) returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_row record;
    v_sent integer := 0;
begin
    for v_row in
        select distinct sm.profile_id
          from public.shop_members sm
         where sm.shop_id = p_shop_id
           and public._nudge_allowed(sm.profile_id, 'shop')
    loop
        perform public._push_to_profile(v_row.profile_id, p_title, p_body, p_order_id);
        v_sent := v_sent + 1;
    end loop;
    return v_sent;
exception
    when others then
        -- إشعار فاشل ما بيوقفش أي حاجة.
        return 0;
end $function$;

revoke all on function public._push_shop(uuid, text, text, uuid) from public;
revoke all on function public._push_shop(uuid, text, text, uuid) from anon;
revoke all on function public._push_shop(uuid, text, text, uuid) from authenticated;

-- ── ٤) التذكيرات: بدل الإلغاء ──────────────────────────────────────────────
create or replace function public._order_age_reminders(
    p_shop_minutes integer default 15,
    p_courier_minutes integer default 30,
    p_confirmed_minutes integer default 30,
    p_assigned_minutes integer default 60,
    p_picking_minutes integer default 90,
    p_delivering_minutes integer default 150
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_row        record;
    v_shop       integer := 0;
    v_no_courier integer := 0;
    v_assigned   integer := 0;
    v_picking    integer := 0;
    v_delivering integer := 0;
    v_reason     text;
    -- التذكير نفسه ما يتكررش أكتر من مرة كل ١٠ دقايق على نفس الأوردر.
    c_gap constant interval := interval '10 minutes';
begin
    -- المحل اللي مردش على الأوردر.
    for v_row in
        select o.id, o.code, o.created_at,
               (select os.shop_id from public.order_shops os
                 where os.order_id = o.id and os.shop_id is not null
                 order by os.position limit 1) as shop_id
          from public.orders o
         where o.status = 'placed'
           and o.courier_id is null
           and o.created_at < now() - make_interval(mins => greatest(coalesce(p_shop_minutes, 15), 1))
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by o.created_at
         limit 50
    loop
        v_reason := format('المحل لسه ما ردش على الأوردر بعد %s دقيقة.',
                           greatest(coalesce(p_shop_minutes, 15), 1));
        perform public._order_delay(v_row.id, v_reason);
        if v_row.shop_id is not null then
            perform public._push_shop(
                v_row.shop_id,
                'أوردر مستني ردك',
                format('أوردر #%s مستني من %s دقيقة. العميل مستني، والوقت بيعدي.',
                       v_row.code,
                       (extract(epoch from (now() - v_row.created_at)) / 60)::int),
                v_row.id);
        end if;
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_shop := v_shop + 1;
    end loop;

    -- المحل جهّز (أو قبل) ومحدش خد الأوردر: التذكير للمناديب المتاحين.
    for v_row in
        select o.id, o.code, o.created_at, o.status
          from public.orders o
         where o.status in ('ready', 'confirmed')
           and o.courier_id is null
           and o.updated_at < now() - make_interval(
                 mins => greatest(coalesce(
                     case when o.status = 'ready' then p_courier_minutes else p_confirmed_minutes end, 30), 1))
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by o.updated_at
         limit 50
    loop
        v_reason := case when v_row.status = 'ready'
                         then 'الأوردر جاهز ومستني مندوب ياخده.'
                         else 'المحل قبل الأوردر ومستني مندوب ياخده.' end;
        perform public._order_delay(v_row.id, v_reason);
        -- نفس إشعار «جاهز للاستلام» اللي بيروح للمناديب المتاحين.
        perform public._notify('status', v_row.id, 'ready');
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_no_courier := v_no_courier + 1;
    end loop;

    -- مندوب ماسك الأوردر والمحل لسه ما سلمهوش.
    for v_row in
        select o.id, o.code, o.courier_id, o.customer_id, o.assigned_at, o.updated_at
          from public.orders o
         where o.status = 'assigned'
           and coalesce(o.assigned_at, o.updated_at) < now() - make_interval(mins => greatest(coalesce(p_assigned_minutes, 60), 1))
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by coalesce(o.assigned_at, o.updated_at)
         limit 50
    loop
        v_reason := 'المندوب خد الأوردر والمحل لسه بيجهّزه.';
        perform public._order_delay(v_row.id, v_reason);
        if v_row.courier_id is not null then
            perform public._push_to_profile(v_row.courier_id, 'المحل لسه بيجهّز',
                format('أوردر #%s مستني من المحل. كلّم المحل، أو خد رحلة تانية وهو بيجهّز.', v_row.code),
                v_row.id);
        end if;
        perform public._push_customer_order(v_row.id, 'أوردرك اتأخر شوية',
            'المندوب وصل المحل والمحل لسه بيجهّز. بنتابع.', 'delay');
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_assigned := v_assigned + 1;
    end loop;

    -- مندوب في الطريق للمحل.
    for v_row in
        select o.id, o.code, o.courier_id, o.customer_id, o.updated_at
          from public.orders o
         where o.status = 'picking_up'
           and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_picking_minutes, 90), 1))
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by o.updated_at
         limit 50
    loop
        v_reason := 'المندوب في مرحلة الاستلام من وقت طويل.';
        perform public._order_delay(v_row.id, v_reason);
        if v_row.courier_id is not null then
            perform public._push_to_profile(v_row.courier_id, 'استلام متأخر',
                format('أوردر #%s لسه في مرحلة الاستلام. كلّم المحل أو العميل.', v_row.code),
                v_row.id);
        end if;
        perform public._push_customer_order(v_row.id, 'أوردرك اتأخر شوية',
            'المندوب لسه بيستلم من المحل. تقدر تكلمه من شاشة الأوردر.', 'delay');
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_picking := v_picking + 1;
    end loop;

    -- مندوب مستلم وطالع للعميل.
    for v_row in
        select o.id, o.code, o.courier_id, o.customer_id, o.updated_at
          from public.orders o
         where o.status = 'delivering'
           and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_delivering_minutes, 150), 1))
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by o.updated_at
         limit 50
    loop
        v_reason := 'المندوب في الطريق للعميل من وقت طويل.';
        perform public._order_delay(v_row.id, v_reason);
        perform public._push_customer_order(v_row.id, 'المندوب في الطريق',
            'المندوب لسه في الطريق. تقدر تكلمه من شاشة الأوردر.', 'delay');
        if v_row.courier_id is not null then
            perform public._push_to_profile(v_row.courier_id, 'العميل مستني',
                format('أوردر #%s لسه في الطريق. كلّم العميل لو محتاج توصل.', v_row.code),
                v_row.id);
        end if;
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_delivering := v_delivering + 1;
    end loop;

    return jsonb_build_object(
        'shop_unanswered', v_shop,
        'no_courier', v_no_courier,
        'assigned_waiting', v_assigned,
        'picking_late', v_picking,
        'delivering_late', v_delivering,
        'cancelled', 0
    );
end $function$;

revoke all on function public._order_age_reminders(integer, integer, integer, integer, integer, integer) from public;
revoke all on function public._order_age_reminders(integer, integer, integer, integer, integer, integer) from anon;
revoke all on function public._order_age_reminders(integer, integer, integer, integer, integer, integer) from authenticated;

-- ── ٥) الاسم القديم يبقى تذكير، مش إلغاء ────────────────────────────────────
-- أي حد لسه بينادي _close_stale_orders (كورن قديم، سكربت، إيد) بيلاقي تذكيرات.
-- الاسم اتساب عن قصد عشان ما ينكسرش نداء موجود، والتوقيع زي ما هو.
create or replace function public._close_stale_orders(
    p_shop_minutes integer default 15,
    p_courier_minutes integer default 30,
    p_confirmed_minutes integer default 30,
    p_assigned_minutes integer default 60,
    p_picking_minutes integer default 90,
    p_delivering_minutes integer default 150
) returns jsonb
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select public._order_age_reminders(
        p_shop_minutes, p_courier_minutes, p_confirmed_minutes,
        p_assigned_minutes, p_picking_minutes, p_delivering_minutes);
$function$;

revoke all on function public._close_stale_orders(integer, integer, integer, integer, integer, integer) from public;
revoke all on function public._close_stale_orders(integer, integer, integer, integer, integer, integer) from anon;
revoke all on function public._close_stale_orders(integer, integer, integer, integer, integer, integer) from authenticated;

-- ── ٦) الإلغاء بالإيد مسار الإدارة بس ───────────────────────────────────────
revoke all on function public._system_cancel_order(uuid, text) from public;
revoke all on function public._system_cancel_order(uuid, text) from anon;
revoke all on function public._system_cancel_order(uuid, text) from authenticated;

-- ── ٧) المندوب المستني محل يقدر ياخد رحلات تانية ───────────────────────────
-- السقف كان بيعدّ كل أوردر في إيد المندوب لسه ما استلمش منه، فمندوب مستني محل
-- يجهّز كان بيقف عند ٢ وما يقدرش ياخد تالت. دلوقتي الأوردر اللي المحل لسه
-- بيجهّزه (placed/confirmed والمندوب ماسكه) مش بياخد مكان؛ اللي المحل خلّصه
-- واستنى (assigned) هو اللي بياخد.
create or replace function public.courier_claim_basket(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_order   public.orders;
    v_zone    public.zones;
    v_cap     integer;
    v_stops   integer;
    v_baskets integer;
    v_cash    integer;
    v_holding integer;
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
end $function$;

-- ── ٨) كورن التذكيرات ──────────────────────────────────────────────────────
select cron.unschedule(jobid)
  from cron.job
 where jobname = 'order-age-reminders';

select cron.schedule(
    'order-age-reminders',
    '*/5 * * * *',
    $$select public._order_age_reminders()$$
);
