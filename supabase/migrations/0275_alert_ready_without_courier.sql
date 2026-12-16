-- 0275 — تنبيه للأوبس لما أوردر يبقى جاهز ومفيش مندوب.
--
-- الفجوة اللي كشفها QA على أوردر #PJSF: المحل قَبِل وقفل، والأوردر مشي لـready
-- من غير مندوب. _ops_tg_stale_orders بتنبه على status='placed' بس — مفيش أي
-- تنبيه للأوردر الجاهز اللي مفيش حد بياخده، و ops_alert_count فضل صفر.
--
-- دالة جديدة (مش تعديل على الموجودة) بنفس أدوات التنبيه الموجودة:
-- ops_tg_order_alerts بتمنع التكرار لكل (أوردر، نوع)، و _ops_tg_enqueue
-- هي نفس طابور تليجرام.
create or replace function public._ops_tg_ready_without_courier(p_minutes integer default 10)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_row   record;
  v_count integer := 0;
  v_mins  integer;
  v_shop  text;
begin
  for v_row in
    select o.*
      from public.orders o
     where o.status in ('ready', 'confirmed')
       and o.courier_id is null
       and coalesce(o.ready_at, o.updated_at, o.created_at)
           < now() - make_interval(mins => greatest(coalesce(p_minutes, 10), 1))
       and not exists (
             select 1 from public.ops_tg_order_alerts a
              where a.order_id = o.id and a.kind = 'ready_no_courier')
     order by coalesce(o.ready_at, o.updated_at, o.created_at)
     limit 20
  loop
    insert into public.ops_tg_order_alerts (order_id, kind)
    values (v_row.id, 'ready_no_courier')
    on conflict do nothing;
    continue when not found;

    v_mins := greatest(1, floor(extract(epoch from (now() - coalesce(v_row.ready_at, v_row.updated_at, v_row.created_at))) / 60)::integer);
    v_shop := public._ops_tg_order_shop_name(v_row.id);

    perform public._ops_tg_enqueue(
        '<b>أوردر #' || public._ops_tg_escape(v_row.code) || ' جاهز ومفيش مندوب خده</b> · عدّى '
        || v_mins || ' دقيقة'
        || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'))
        || E'\n' || 'الحساب: ' || (v_row.total_cents / 100) || ' جنيه'
        || E'\n' || 'الأكل جاهز ومستني — محتاج مندوب دلوقتي.');
    update public.orders
       set ops_alert_count = coalesce(ops_alert_count, 0) + 1
     where id = v_row.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;

revoke all on function public._ops_tg_ready_without_courier(integer) from public, anon, authenticated;

select cron.schedule('ops-ready-no-courier', '*/5 * * * *',
  'select public._ops_tg_ready_without_courier(10)');
