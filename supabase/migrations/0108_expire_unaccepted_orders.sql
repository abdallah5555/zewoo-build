-- 0108: an order nobody takes cannot sit in the feed forever.
--
-- An order rots in one of two ways with no courier on it: the shop never
-- answered, so it stays 'placed'; or the shop finished it and it went 'ready',
-- where the courier feed shows it, and no courier ever took it. Both are
-- cancelled after app_settings.courier_offer_timeout_minutes.
--
-- An order the shop has already accepted is left alone on purpose: the shop is
-- cooking it, and cancelling a real order costs more than a stale one.
--
-- The cancel goes through public.order_transition(), the same function the ops
-- screen uses, so there is no ledger row, no refund and no courier fee, and the
-- order_events row carries the note the customer copy already reads.

alter table public.app_settings
  add column if not exists courier_offer_timeout_minutes integer not null default 15;

-- order_transition decides who may cancel from auth.uid(). A cron job has no
-- user, so it says so explicitly for the length of one statement instead of
-- pretending to be a person in the audit trail.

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

create or replace function public.expire_unaccepted_orders()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_row   record;
    v_count integer := 0;
    v_mins  integer;
    v_shop  text;
    v_why   text;
begin
    select greatest(coalesce(courier_offer_timeout_minutes, 15), 1) into v_mins
      from public.app_settings limit 1;
    v_mins := coalesce(v_mins, 15);

    for v_row in
        select o.id, o.code, o.status, o.total_cents,
               (o.status = 'ready') as was_ready
          from public.orders o
         where o.courier_id is null
           and (
                (o.status in ('placed', 'confirmed')
                 and o.created_at < now() - make_interval(mins => v_mins)
                 -- محل قبل الأوردر وبيحضّره: سيب الأوردر لحاله، إلغاؤه بيخسّر أكتر
                 -- من أوردر قديم واقف. ده اللي بيغطي "سبيب اللي المحل شغال عليه".
                 and not exists (select 1 from public.order_shops s
                                  where s.order_id = o.id
                                    and s.status in ('accepted', 'ready')))
                or (o.status = 'ready'
                    and coalesce(o.ready_at, o.created_at) < now() - make_interval(mins => v_mins))
           )
         order by o.created_at
         limit 50
    loop
        begin
            perform set_config('delivery.system_transition', 'on', true);
            perform public.order_transition(v_row.id, 'cancelled', 'auto_cancelled_no_courier');
            perform set_config('delivery.system_transition', '', true);
        exception when others then
            -- سيبها للدورة الجاية بدل ما الكرون كله يقع.
            perform set_config('delivery.system_transition', '', true);
            continue;
        end;

        v_shop := public._ops_tg_order_shop_name(v_row.id);
        v_why  := case when v_row.was_ready
                       then 'المحل خلصه ومحدش خده من المندوبين'
                       else 'المحل مجاوبش على الأوردر' end;

        perform public._ops_tg_enqueue(
            '<b>أوردر #' || public._ops_tg_escape(v_row.code) || ' اتلغى تلقائي</b>'
            || E'\n' || v_why
            || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'))
            || E'\n' || 'الحساب: ' || (v_row.total_cents / 100) || ' جنيه'
            || E'\n' || 'عدّى ' || v_mins || ' دقيقة من غير مندوب');

        v_count := v_count + 1;
    end loop;

    return v_count;
end $function$;

-- كل دقيقة، عشان الأوردر ما يقعدش في الطابور أكتر من الوقت المسموح.
select cron.unschedule('expire-unaccepted-orders')
 where exists (select 1 from cron.job where jobname = 'expire-unaccepted-orders');

select cron.schedule('expire-unaccepted-orders', '* * * * *',
                     'select public.expire_unaccepted_orders()');

-- نفس الإلغاء التلقائي بيبعت سطره ومعاه السبب، فالسطر العام بتاع "الأوردر اتلغى"
-- بيتخطى وقتها بس. الإلغاء اليدوي زي ما هو.

CREATE OR REPLACE FUNCTION public._ops_tg_order_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_body text;
    v_shop text;
    v_name text;
    v_phone text;
begin
    if new.status is not distinct from old.status then return null; end if;

    if new.status = 'assigned' then
        v_shop := public._ops_tg_order_shop_name(new.id);
        select p.full_name, p.phone into v_name, v_phone
          from public.couriers c join public.profiles p on p.id = c.profile_id
         where c.profile_id = new.courier_id;

        v_body := '<b>مندوب خد أوردر #' || public._ops_tg_escape(new.code) || '</b> · '
                  || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
                  || E'\n' || 'المندوب: ' || public._ops_tg_escape(coalesce(v_name, '—'))
                  || coalesce(' · ' || public._ops_tg_escape(v_phone), '')
                  || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'));
        perform public._ops_tg_enqueue(v_body);

    elsif new.status = 'cancelled' then
        -- الإلغاء التلقائي بيبعت سطره بنفسه ومعاه السبب، فمش محتاج سطر تاني.
        if coalesce(current_setting('delivery.system_transition', true), '') = 'on' then
            return null;
        end if;
        v_shop := public._ops_tg_order_shop_name(new.id);
        v_body := '<b>أوردر #' || public._ops_tg_escape(new.code) || ' اتلغى</b> · '
                  || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
                  || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'))
                  || E'\n' || 'الحساب كان: ' || (new.total_cents / 100) || ' جنيه';
        perform public._ops_tg_enqueue(v_body);
    end if;

    return null;
end $function$;
