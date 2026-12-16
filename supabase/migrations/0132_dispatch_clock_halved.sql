-- 0132: نصّفنا أرقام ساعة التوزيع: ٢ / ٤ / ١٠ دقايق بدل ٤ / ٨ / ٢٠.
--
-- نفس السلوك بالظبط: ٢ دقيقة رسالة للعميل إننا بندور، ٤ دقايق توسيع البحث
-- وتنبيه أوبس، ١٠ دقايق سؤال العميل تستنى ولا تلغي. اللي ما يردش بيفضل مستني.
-- مفيش ساعة بتلغي أوردر — ده ما اتغيرش.
--
-- 0131 اتشغلت خلاص، فده ميجريشن جديد بيعيد تعريف الدالة بالأرقام الجديدة بس.

begin;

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
           and coalesce(o.ready_at, o.placed_at, o.created_at) < now() - interval '2 minutes'
         order by o.created_at
         limit 100
    loop
        v_age := extract(epoch from (now() - v_row.since)) / 60.0;

        -- دقيقتين: طمّن العميل إننا لسه بندور. مفيش أي تغيير على الأوردر.
        if v_age >= 2 and not exists (select 1 from public.dispatch_stages s
                                       where s.order_id = v_row.id and s.stage = 1) then
            insert into public.dispatch_stages (order_id, stage) values (v_row.id, 1);
            perform public._push_customer_order(
                v_row.id,
                format('أوردر #%s لسه بندور على مندوب', v_row.code),
                'أوردرك زي ما هو، مش محتاج تعمل حاجة. هنبلغك أول ما حد ياخده.',
                'waiting');
            insert into public.order_events (order_id, actor_id, actor_role, event, note)
            values (v_row.id, null, 'system', 'customer_waiting_notified', 'no courier yet, 2 minutes');
            v_count := v_count + 1;
        end if;

        -- ٤ دقايق: نوسّع البحث ونجهّز الأوبس.
        if v_age >= 4 and not exists (select 1 from public.dispatch_stages s
                                       where s.order_id = v_row.id and s.stage = 2) then
            insert into public.dispatch_stages (order_id, stage) values (v_row.id, 2);
            update public.orders
               set needs_help = true, needs_help_at = coalesce(needs_help_at, now()), updated_at = now()
             where id = v_row.id and needs_help = false;
            perform public._push_couriers_order(v_row.id);
            perform public._nudge_couriers_for_order(v_row.id);
            v_shop := public._ops_tg_order_shop_name(v_row.id);
            perform public._ops_tg_enqueue(
                '<b>أوردر #' || public._ops_tg_escape(v_row.code) || ' مستني مندوب من ٤ دقايق</b>'
                || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'))
                || E'\n' || 'الحساب: ' || (v_row.total_cents / 100) || ' جنيه'
                || E'\n' || 'وسّعنا البحث لكل المناديب. الأوردر مش هيتلغي لوحده.');
            insert into public.order_events (order_id, actor_id, actor_role, event, note)
            values (v_row.id, null, 'system', 'dispatch_widened', 'no courier yet, 4 minutes');
            v_count := v_count + 1;
        end if;

        -- ١٠ دقايق: نسأل العميل. اللي ما يردش بيفضل مستني.
        if v_age >= 10 and not exists (select 1 from public.dispatch_stages s
                                        where s.order_id = v_row.id and s.stage in (3, 4)) then
            insert into public.dispatch_stages (order_id, stage) values (v_row.id, 3);
            perform public._push_customer_order(
                v_row.id,
                format('أوردر #%s لسه مستني مندوب', v_row.code),
                'تحب تستنى شوية كمان ولا تلغي؟ لو ما ردتش هنفضل مستنيين.',
                'wait_choice');
            insert into public.order_events (order_id, actor_id, actor_role, event, note)
            values (v_row.id, null, 'system', 'customer_asked_keep_waiting', 'no courier yet, 10 minutes');
            v_count := v_count + 1;
        end if;
    end loop;

    return v_count;
end $$;
revoke all on function public.dispatch_clock() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
