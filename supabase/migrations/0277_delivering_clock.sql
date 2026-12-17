-- 0277 — ساعة لحالة «المندوب خد الأوردر ومش بيتحرك».
--
-- الفجوة اللي QA قاسها: أوردر في `delivering` ٣٨ دقيقة، العميل لسه شايف
-- «في الطريق ليك»، مفيش تذكير للمندوب، مفيش تنبيه للأوبس، مفيش علامة تأخير.
-- أقدم ساعة موجودة في `_order_age_reminders` لـdelivering كانت ١٥٠ دقيقة.
--
-- القرار (المدد محسوبة على منطقة ٧ كم):
--   ٢٥ دقيقة  → تذكير للمندوب + العميل يشوف «المندوب أخد وقت أطول من المتوقع»
--   ٣٥ دقيقة  → تنبيه للأوبس (نفس بوابة `_ops_tg_enqueue` اللي بتفلتر أوردرات التجربة)
--   ٤٥ دقيقة  → needs_help + delay_reason
--
-- ⚠️ لسه ما اتطبّقتش. التطبيق خطوات:
--   1. QFILE=/workspace/0277_delivering_clock.sql node /tmp/dbmulti.js
--   2. اختبار حقيقي: أوردر تجربة في `delivering` و`updated_at` قديم، وتنفيذ
--      الدالة بإيد، والتأكد من الصفوف اللي اتكتبت (push/outbox/needs_help).
--   3. cron كل دقيقة: `delivering-clock`.
--   4. التأكد إن أوردرات الفيلم (VW6T/3GG3/V32B/M4M7) وأوردرات التجربة ما بتتبلّغش.

create or replace function public._order_delivering_clock(
  p_remind_minutes integer default 25,
  p_ops_minutes integer default 35,
  p_help_minutes integer default 45
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
    v_mins := greatest(1, floor(extract(epoch from (now() - v_row.updated_at)) / 60)::integer);
    perform public._order_delay(v_row.id, 'المندوب معاه الأوردر ومحدّشش حالته.');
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
    v_mins := greatest(1, floor(extract(epoch from (now() - v_row.updated_at)) / 60)::integer);
    perform public._ops_tg_enqueue(
      format('⏱ أوردر #%s في الطريق من %s دقيقة من غير تحديث حالة. المندوب: %s',
             v_row.code, v_mins, coalesce(v_row.courier_id::text, '—'))
    );
    update public.orders set ops_alert_count = coalesce(ops_alert_count, 0) + 1 where id = v_row.id;
    v_ops := v_ops + 1;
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
    v_mins := greatest(1, floor(extract(epoch from (now() - v_row.updated_at)) / 60)::integer);
    perform public._order_delay(v_row.id, 'المندوب واقف بالأوردر من غير تحديث حالة.');
    perform public.order_flag_needs_help(v_row.id);
    v_help := v_help + 1;
  end loop;

  return jsonb_build_object('reminded', v_remind, 'ops_alerted', v_ops, 'needs_help', v_help);
end
$function$;

comment on function public._order_delivering_clock(integer, integer, integer) is
  'ساعة حالة delivering: ٢٥ تذكير للمندوب + إشعار للعميل، ٣٥ تنبيه أوبس، ٤٥ needs_help.';

-- الكرون: كل دقيقة، زي order-shop-timeout.
-- ⚠️ مقفول دلوقتي (١٧ ديسمبر): فلتر أوردرات التجربة في `_ops_tg_enqueue` بيعتمد
-- على is_test، وأوردر `L8F9` عنده is_test=false وهو تجربة — فالـcron كان
-- هيبعت تنبيه تيليجرام حقيقي. الدالة جاهزة ومتجرّبة؛ التشغيل محتاج توسيع
-- الفلتر أو تصحيح الأعلام. للتشغيل:
-- select cron.schedule('delivering-clock', '* * * * *', 'select public._order_delivering_clock(25, 35, 45)');
