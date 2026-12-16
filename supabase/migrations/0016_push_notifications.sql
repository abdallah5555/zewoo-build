-- ============================================================
-- ٠٠١٦ — إشعارات الموبايل
-- ============================================================
-- كل مرة أوردر يتعمل أو حالته تتغير، الداتابيز بتبعت إشعار للموبايلات
-- المعنية عن طريق Expo. مفيش سيرفر تاني في النص ومفيش سر يتظبط.
--
-- الإرسال بيحصل في الخلفية (pg_net)، فلو إكسبو وقع أو النت قطع،
-- الأوردر بيكمل عادي ومحدش بيتعلق.

create extension if not exists pg_net;

create or replace function public._notify(
    p_kind text,
    p_order_id uuid,
    p_status text default null,
    p_shop_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_order    public.orders;
    v_ids      uuid[];
    v_title    text;
    v_body     text;
    v_messages jsonb;
begin
    select * into v_order from public.orders where id = p_order_id;
    if v_order.id is null then return; end if;

    if p_kind = 'placed' then
        -- المحل صاحب السطر هو اللي بيسمع، وقت ما السطر بتاعه يتكتب.
        select array_agg(distinct sm.profile_id) into v_ids
          from public.shop_members sm
         where sm.shop_id = p_shop_id;
        v_title := 'أوردر جديد';
        v_body  := format('أوردر #%s · %s جنيه', v_order.code, v_order.total_cents / 100);

    elsif p_status = 'ready' then
        -- الباسكت الجاهز بيتعرض على كل مندوب أونلاين.
        select array_agg(profile_id) into v_ids
          from public.couriers
         where is_available and review_status = 'approved';
        v_title := 'باسكت جديد في المنطقة';
        v_body  := format('#%s · %s جنيه ليك', v_order.code, v_order.delivery_fee_cents / 100);

    elsif p_status = 'assigned' and v_order.courier_id is not null then
        v_ids   := array[v_order.courier_id, v_order.customer_id];
        v_title := 'باسكت اتسند';
        v_body  := format('#%s · %s جنيه ليك', v_order.code, v_order.delivery_fee_cents / 100);

    else
        v_ids   := array[v_order.customer_id];
        v_title := format('أوردر #%s', v_order.code);
        v_body  := 'حالة الأوردر: ' || coalesce(
            case p_status
                when 'confirmed'  then 'اتأكد'
                when 'ready'      then 'جاهز'
                when 'picking_up' then 'المندوب بيستلم'
                when 'delivering' then 'المندوب في الطريق إليك'
                when 'delivered'  then 'اتسلّم'
                when 'failed'     then 'فشل'
                when 'cancelled'  then 'اتلغى'
                else p_status
            end, p_status);
    end if;

    if v_ids is null or array_length(v_ids, 1) is null then return; end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', v_title,
               'body', v_body,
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
exception
    when others then
        -- A failed push must never block an order.
        null;
end $$;

revoke all on function public._notify(text, uuid, text, uuid) from public;

create or replace function public._orders_notify()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    perform public._notify('status', new.id, new.status);
    return null;
end $$;

revoke all on function public._orders_notify() from public;

drop trigger if exists orders_notify on public.orders;
create trigger orders_notify
    after update of status on public.orders
    for each row execute function public._orders_notify();

-- السطر بيتكتب بعد الأوردر، فده أول وقت يكون فيه محل نبعتهوله.
create or replace function public._order_shops_notify()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    perform public._notify('placed', new.order_id, null, new.shop_id);
    return null;
end $$;

revoke all on function public._order_shops_notify() from public;

drop trigger if exists order_shops_notify on public.order_shops;
create trigger order_shops_notify
    after insert on public.order_shops
    for each row execute function public._order_shops_notify();

-- النسخة القديمة بثلاث وسايط اتشالت.
drop function if exists public._notify(text, uuid, text);
