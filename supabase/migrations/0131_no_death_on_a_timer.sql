-- 0131: الأوردر ما بيموتش على مؤقت.
--
-- قبل كده: بعد ٤ دقايق needs_help، وبعد courier_offer_timeout_minutes (١٥)
-- expire_unaccepted_orders كانت بتلغيه تلقائي «auto_cancelled_no_courier».
-- يعني عميل مستعد يستنى كان بيخسر أوردره والساعة هي اللي بتلغي.
--
-- دلوقتي: الساعة بتكلّم وتوسّع البحث وتسأل، ومش بتلغي. الإلغاء بقى من العميل
-- أو الأوبس أو المحل بس.
--   دقيقة ٤  : رسالة للعميل «لسه بندور على مندوب»، مفيش أي تغيير على الأوردر
--   دقيقة ٨  : توسيع البحث (بوش تاني للمتاحين + تنبيه للمش متاحين) + تنبيه أوبس
--   دقيقة ٢٠ : سؤال للعميل: تستنى ولا تلغي؟ اللي ما يردش بيفضل مستني
-- ومفيش مرحلة رابعة.
--
-- المراحل متسجلة في dispatch_stages عشان ما تتكررش، وسحب الكرون القديم اللي
-- كان بيلغي.

begin;

create table if not exists public.dispatch_stages (
    order_id uuid not null references public.orders(id) on delete cascade,
    stage integer not null,
    sent_at timestamptz not null default now(),
    primary key (order_id, stage)
);
revoke all on public.dispatch_stages from public, anon, authenticated;

-- رسالة لعميل أوردر معيّن، ومعاها نوعها عشان التطبيق يعرف يعمل إيه.
create or replace function public._push_customer_order(
    p_order_id uuid, p_title text, p_body text, p_kind text)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_customer uuid;
    v_messages jsonb;
begin
    select customer_id into v_customer from public.orders where id = p_order_id;
    if v_customer is null then return; end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', p_title,
               'body', p_body,
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('order_id', p_order_id, 'kind', p_kind)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = v_customer and t.token like 'Expo%';
    if v_messages is null then return; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
end $$;
revoke all on function public._push_customer_order(uuid, text, text, text) from public, anon, authenticated;

-- العميل قال «هستنى»: بنسجلها، وما بنسألوش تاني.
create or replace function public.order_keep_waiting(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
begin
    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id <> auth.uid() then raise exception 'NOT_ALLOWED'; end if;
    if v_order.status in ('delivered', 'cancelled', 'failed') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    insert into public.dispatch_stages (order_id, stage) values (p_order_id, 4)
    on conflict do nothing;
    insert into public.order_events (order_id, actor_id, actor_role, event)
    values (p_order_id, auth.uid(), 'customer', 'customer_keep_waiting');
end $$;
grant execute on function public.order_keep_waiting(uuid) to authenticated;

-- الساعة: بتنبّه، بتوسّع، بتسأل. مش بتلغي.
create or replace function public.dispatch_clock()
returns integer
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_row   record;
    v_age   numeric;
    v_count integer := 0;
    v_shop  text;
begin
    for v_row in
        select o.id, o.code, o.status, o.total_cents,
               coalesce(o.ready_at, o.placed_at, o.created_at) as since
          from public.orders o
         where o.courier_id is null
           and o.status in ('placed', 'confirmed', 'ready')
           and coalesce(o.ready_at, o.placed_at, o.created_at) < now() - interval '4 minutes'
         order by o.created_at
         limit 100
    loop
        v_age := extract(epoch from (now() - v_row.since)) / 60.0;

        -- ٤ دقايق: طمّن العميل إننا لسه بندور. مفيش أي تغيير على الأوردر.
        if v_age >= 4 and not exists (select 1 from public.dispatch_stages s
                                       where s.order_id = v_row.id and s.stage = 1) then
            insert into public.dispatch_stages (order_id, stage) values (v_row.id, 1);
            perform public._push_customer_order(
                v_row.id,
                format('أوردر #%s لسه بندور على مندوب', v_row.code),
                'أوردرك زي ما هو، مش محتاج تعمل حاجة. هنبلغك أول ما حد ياخده.',
                'waiting');
            insert into public.order_events (order_id, actor_id, actor_role, event, note)
            values (v_row.id, null, 'system', 'customer_waiting_notified', 'no courier yet, 4 minutes');
            v_count := v_count + 1;
        end if;

        -- ٨ دقايق: نوسّع البحث ونجهّز الأوبس.
        if v_age >= 8 and not exists (select 1 from public.dispatch_stages s
                                       where s.order_id = v_row.id and s.stage = 2) then
            insert into public.dispatch_stages (order_id, stage) values (v_row.id, 2);
            update public.orders
               set needs_help = true, needs_help_at = coalesce(needs_help_at, now()), updated_at = now()
             where id = v_row.id and needs_help = false;
            perform public._push_couriers_order(v_row.id);
            perform public._nudge_couriers_for_order(v_row.id);
            v_shop := public._ops_tg_order_shop_name(v_row.id);
            perform public._ops_tg_enqueue(
                '<b>أوردر #' || public._ops_tg_escape(v_row.code) || ' مستني مندوب من ٨ دقايق</b>'
                || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'))
                || E'\n' || 'الحساب: ' || (v_row.total_cents / 100) || ' جنيه'
                || E'\n' || 'وسّعنا البحث لكل المناديب. الأوردر مش هيتلغي لوحده.');
            insert into public.order_events (order_id, actor_id, actor_role, event, note)
            values (v_row.id, null, 'system', 'dispatch_widened', 'no courier yet, 8 minutes');
            v_count := v_count + 1;
        end if;

        -- ٢٠ دقيقة: نسأل العميل. اللي ما يردش بيفضل مستني.
        if v_age >= 20 and not exists (select 1 from public.dispatch_stages s
                                        where s.order_id = v_row.id and s.stage in (3, 4)) then
            insert into public.dispatch_stages (order_id, stage) values (v_row.id, 3);
            perform public._push_customer_order(
                v_row.id,
                format('أوردر #%s لسه مستني مندوب', v_row.code),
                'تحب تستنى شوية كمان ولا تلغي؟ لو ما ردتش هنفضل مستنيين.',
                'wait_choice');
            insert into public.order_events (order_id, actor_id, actor_role, event, note)
            values (v_row.id, null, 'system', 'customer_asked_keep_waiting', 'no courier yet, 20 minutes');
            v_count := v_count + 1;
        end if;
    end loop;

    return v_count;
end $$;
revoke all on function public.dispatch_clock() from public, anon, authenticated;

-- الكرون القديم اللي كان بيلغي بيتشال، والساعة الجديدة بتحل مكانه.
do $$
begin
    if exists (select 1 from cron.job where jobname = 'expire-unaccepted-orders') then
        perform cron.unschedule('expire-unaccepted-orders');
    end if;
    if exists (select 1 from cron.job where jobname = 'dispatch-clock') then
        perform cron.unschedule('dispatch-clock');
    end if;
    perform cron.schedule('dispatch-clock', '* * * * *', 'select public.dispatch_clock()');
exception when others then
    raise notice 'cron not available: %', sqlerrm;
end $$;

drop function if exists public.expire_unaccepted_orders();

notify pgrst, 'reload schema';
commit;
