-- 0304 · الساعة ما ترجعش لورا كل ما تذكّر
--
-- `_order_delay` كانت بتحدّث `updated_at`، وكل فروع الساعة بتقيس عليه. يعني أول
-- تذكير عند ٢٥ دقيقة كان بيرجّع العدّاد، فالتنبيه بتاع ٣٥ دقيقة كان فعليًا بيطلع
-- بعد ٦٠، والـneeds_help بعد ١٠٥. الدليل: `#ZXJ4` عند 11:32Z اتعمل له تذكير
-- و`updated_at` بقى 11:32 — بعد ما كان 10:40.
--
-- الإصلاح: السبب بيتكتب من غير ما `updated_at` يتلمس.
--
CREATE OR REPLACE FUNCTION public._order_delivering_clock(p_remind_minutes integer DEFAULT 25, p_ops_minutes integer DEFAULT 35, p_help_minutes integer DEFAULT 45)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row record;
  v_mins integer;
  v_remind integer := 0;
  v_ops integer := 0;
  v_help integer := 0;
  c_gap constant interval := interval '10 minutes';
begin
  -- ── ٢٥ دقيقة: تذكير للمندوب + العميل يعرف ───────────────────────────────
  for v_row in
    select o.id, o.code, o.courier_id, o.updated_at, o.delay_reminded_at
    from public.orders o
    where o.status = 'delivering'
      and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_remind_minutes, 25), 1))
      and o.updated_at < now() - interval '2 minutes'
      and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
      and coalesce(o.needs_help, false) = false
    order by o.updated_at
    limit 50
  loop
    begin
    v_mins := greatest(1, floor(extract(epoch from (now() - v_row.updated_at)) / 60)::integer);
    -- 0304: `_order_delay` بتعمل `updated_at = now()`، والساعة كلها متبنية على
    -- `updated_at` — يعني التذكير كان بيرجّع الساعة لورا، فالتنبيه بتاع ٣٥ دقيقة
    -- بقى ٦٠، والـneeds_help بقى ١٠٥. بنكتب السبب من غير ما نلمس updated_at.
    update public.orders
       set delay_reason = coalesce(nullif(btrim(delay_reason), ''), 'المندوب معاه الأوردر ومحدّشش حالته.'),
           delay_reason_at = coalesce(delay_reason_at, now())
     where id = v_row.id;
    if v_row.courier_id is not null then
      perform public._push_to_profile(
        v_row.courier_id,
        'العميل مستني — حدّث حالة الأوردر',
        format('أوردر #%s معاك من %s دقيقة ومفيش تحديث. حدّث الحالة أو كلّم العميل.', v_row.code, v_mins),
        v_row.id
      );
    end if;
    -- العميل: نفس قناة الإشعارات المستخدمة في بقية الحالات.
    perform public._notify('status', v_row.id, 'delivering');
    update public.orders set delay_reminded_at = now() where id = v_row.id;
    v_remind := v_remind + 1;
    exception when others then raise notice 'clock row skipped: %', sqlerrm;
    end;
  end loop;

  -- ── ٣٥ دقيقة: تنبيه للأوبس ───────────────────────────────────────────────
  for v_row in
    select o.id, o.code, o.courier_id, o.updated_at, o.ops_alert_count
    from public.orders o
    where o.status = 'delivering'
      and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_ops_minutes, 35), 1))
      and coalesce(o.ops_alert_count, 0) = 0
    order by o.updated_at
    limit 50
  loop
    begin
    v_mins := greatest(1, floor(extract(epoch from (now() - v_row.updated_at)) / 60)::integer);
    perform public._ops_tg_enqueue(
      format('⏱ أوردر #%s في الطريق من %s دقيقة من غير تحديث حالة. المندوب: %s',
             v_row.code, v_mins, coalesce(v_row.courier_id::text, '—'))
    );
    update public.orders set ops_alert_count = coalesce(ops_alert_count, 0) + 1 where id = v_row.id;
    v_ops := v_ops + 1;
    exception when others then raise notice 'clock row skipped: %', sqlerrm;
    end;
  end loop;

  -- ── ٤٥ دقيقة: يتحوّل لـneeds_help حقيقي ──────────────────────────────────
  for v_row in
    select o.id, o.code, o.updated_at
    from public.orders o
    where o.status = 'delivering'
      and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_help_minutes, 45), 1))
      and coalesce(o.needs_help, false) = false
    order by o.updated_at
    limit 50
  loop
    begin
    v_mins := greatest(1, floor(extract(epoch from (now() - v_row.updated_at)) / 60)::integer);
    perform public._order_delay(v_row.id, 'المندوب واقف بالأوردر من غير تحديث حالة.');
    -- 0303: `order_flag_needs_help` بتشترط دور أوبس وبتشترط أوردر مستني مندوب،
    -- فالـcron (مفيش JWT) كان بيرمي NOT_ALLOWED ويرجّع الفانكشن كلها معاه.
    -- بنكتب العلم هنا على طول: الأوردر في الطريق، والمندوب لسه عليه.
    update public.orders
       set needs_help = true,
           needs_help_at = now(),
           needs_help_reason = coalesce(nullif(btrim(coalesce(delay_reason, '')), ''), 'المندوب واقف بالأوردر من غير تحديث حالة.'),
           updated_at = updated_at
     where id = v_row.id
       and coalesce(needs_help, false) = false;
    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (v_row.id, null, 'system', 'needs_help', 'المندوب واقف بالأوردر من غير تحديث حالة.');
    v_help := v_help + 1;
    exception when others then raise notice 'clock row skipped: %', sqlerrm;
    end;
  end loop;

  return jsonb_build_object('reminded', v_remind, 'ops_alerted', v_ops, 'needs_help', v_help);
end
$function$
