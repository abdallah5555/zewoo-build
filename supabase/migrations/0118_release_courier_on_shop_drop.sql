-- 0118: المحل يرفض أوردر ومندوب ماسكه — المندوب بيتفكّ ويتقاله.
--
-- دلوقتي المندوب بياخد الأوردر من أول ما العميل يطلبه (0117)، فبقى ممكن يحصل
-- إن المحل يرفض بعد ما المندوب خده. قبل كده _order_advance كانت بتتعامل مع
-- placed و confirmed بس، فالأوردر كان بيفضل ماسك المندوب والمحل رافض، ومفيش
-- حاجة بتقفل الأوردر ولا بتقول للمندوب حاجة.
--
-- بقى: لو كل المحلات خرجت من السلة والمندوب ماسك الأوردر، الأوردر بيتلغي،
-- والمندوب بيتفكّ من غير ما ياخد عقوبة أو سعة، وبيوصله إشعار إن الأوردر مش
-- مطلوب منه. لو لسه فيه محل تاني في السلة، الأوردر بيفضل معاه عادي.

begin;

-- إشعار لشخص واحد على أوردر معيّن.
create or replace function public._push_to_profile(
    p_profile_id uuid,
    p_title text,
    p_body text,
    p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_messages jsonb;
begin
    if p_profile_id is null then return; end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', p_title,
               'body', p_body,
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('order_id', p_order_id)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = p_profile_id
       and t.token like 'Expo%';
    if v_messages is null then return; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
end $$;
revoke all on function public._push_to_profile(uuid, text, text, uuid) from public, anon, authenticated;

-- الأوردر اتلغى ومندوب ماسكه: يتفكّ، ويتقاله.
create or replace function public._notify_courier_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
begin
    if new.status = 'cancelled' and old.courier_id is not null then
        perform public._push_to_profile(
            old.courier_id,
            format('أوردر #%s اتلغى', new.code),
            'مش مطلوب منك، شيله من قائمتك',
            new.id);
        update public.orders
           set courier_id = null, assigned_at = null, updated_at = now()
         where id = new.id;
        insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
        values (new.id, null, 'system', 'courier_released', new.status, new.status,
                'auto: order cancelled while a courier held it');
    end if;
    return null;
exception
    when others then return null;
end $$;

drop trigger if exists orders_courier_cancelled on public.orders;
create trigger orders_courier_cancelled
    after update of status on public.orders
    for each row
    when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
    execute function public._notify_courier_cancelled();

-- نفس التقدّم، بس المندوب اللي ماسك الأوردر بقى داخل الحساب: لو مفيش محل
-- فاضل في السلة، الأوردر بيتقفل.
create or replace function public._order_advance(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_status   text;
    v_next     text;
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
            perform public._order_advance(p_order_id);
        end if;

    elsif v_status = 'confirmed' then
        select count(*) into v_notready from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected', 'ready');
        if v_notready = 0 then
            select case when courier_id is not null then 'assigned' else 'ready' end
              into v_next from public.orders where id = p_order_id;
            v_next := coalesce(v_next, 'ready');
            update public.orders
               set status = v_next, ready_at = now(), updated_at = now()
             where id = p_order_id and status = 'confirmed';
            insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
            values (p_order_id, auth.uid(), 'system', 'order_' || v_next, 'confirmed', v_next,
                    'auto: every remaining shop ready');
        end if;

    elsif v_status in ('ready', 'assigned', 'picking_up') then
        -- المحل رفض أو شال السلة وهو المندوب ماسك الأوردر. لو مفيش محل فاضل
        -- يبقى مفيش حاجة تتوصّل، والأوردر بيتقفل والمندوب بيتفكّ.
        select count(*) into v_left from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected');
        if v_left = 0 then
            perform public._system_cancel_order(p_order_id, 'every shop dropped out after a courier took it');
        end if;
    end if;
end $$;

notify pgrst, 'reload schema';
commit;
