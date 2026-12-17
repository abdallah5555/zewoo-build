-- 0278: ممنوع إلغاء تلقائي لأوردر في إيد مندوب أو فيه فلوس اتحركت.
-- العيب اللي كشفه #YTLQ: تنضيف اختبار الحمل لغى أوردر المندوب دفع فيه ٣٨ جنيه
-- كاش للمحل، وصفّر courier_id، فالفلوس خرجت من إيد المندوب ومفيش أثر في الأوردر
-- غير صف في cash_ledger. القاعدة الجديدة على مستوى السيرفر:
--   ١) أي إلغاء تلقائي يلمس `placed` + مفيش مندوب + مفيش فلوس — وبس.
--   ٢) لو فيه مندوب أو حالة سايقة أو فلوس: الإلغاء بيترفض، والأوردر بيتحط
--      «محتاج مساعدة» بدل ما يختفي.
--   ٣) أي إلغاء بيحصل وفيه فلوس: السبب بيتكتب «إلغاء بعد دفع — محتاج تسوية»
--      والصف بيفضل ظاهر في قايمة التسوية للأوبس.

-- هل حصلت فلوس على الأوردر ده؟ (كاش المندوب للمحل أو تحصيله من العميل،
-- أو أي حالة دفع مش «unpaid» على صفوف المحلات، أو استلام بضاعة)
create or replace function public._order_money_moved(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select exists (
           select 1 from public.cash_ledger l
            where l.order_id = p_order_id
              and l.kind in ('courier_paid_shop', 'courier_collected_customer')
         )
      or exists (
           select 1 from public.order_shops os
            where os.order_id = p_order_id
              and (os.payment_status is distinct from 'unpaid'
                   or os.picked_up_at is not null
                   or os.refund_returned_at is not null)
         );
$function$;

-- نفس الدالة، بمعاملين جداد: الحالة المطلوبة (عشان مهلة المحل ما تلغيش أوردر
-- اتحوّل لـconfirmed في نفس اللحظة)، وp_allow_money للإلغاء اليدوي من الأوبس.
drop function if exists public._system_cancel_order(uuid, text);

create or replace function public._system_cancel_order(
  p_order_id uuid,
  p_note text,
  p_require_status text default null,
  p_allow_money boolean default false
)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_status text;
    v_courier uuid;
    v_shop   uuid;
    v_money  boolean;
begin
    select status, courier_id into v_status, v_courier
      from public.orders where id = p_order_id for update;
    if not found then return; end if;
    if v_status in ('delivered', 'cancelled', 'failed') then return; end if;

    -- المهلة اللي شافت `placed` لازم تتأكد إنه لسه `placed` وهي بتلغى.
    if p_require_status is not null and v_status is distinct from p_require_status then
        return;
    end if;

    v_money := public._order_money_moved(p_order_id);

    if not p_allow_money
       and (v_courier is not null
            or v_status in ('assigned', 'picking_up', 'delivering', 'delivered')
            or v_money) then
        -- ممنوع: الأوردر في إيد مندوب أو فيه فلوس اتحركت. ما بنلغيش، بنرفعه للأوبس.
        update public.orders
           set needs_help = true,
               needs_help_at = coalesce(needs_help_at, now()),
               needs_help_reason = coalesce(needs_help_reason,
                 'إلغاء تلقائي ممنوع — الأوردر في إيد المندوب أو فيه فلوس اتحركت'),
               updated_at = now()
         where id = p_order_id;

        insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
        values (p_order_id, auth.uid(), 'system', 'cancel_blocked_money_or_courier', v_status, v_status,
                coalesce(p_note, '') || ' · refused: courier or money on the order');
        return;
    end if;

    update public.orders
       set status = 'cancelled',
           closed_at = now(),
           updated_at = now(),
           cancel_reason = case
             when v_money then 'إلغاء بعد دفع — محتاج تسوية'
             else coalesce(cancel_reason, nullif(btrim(p_note), ''))
           end
     where id = p_order_id;
    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null;

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, auth.uid(), 'system', 'order_cancelled', v_status, 'cancelled',
            case when v_money then coalesce(p_note, '') || ' · cash moved: settlement required' else p_note end);

    for v_shop in
        select id from public.order_shops where order_id = p_order_id order by created_at
    loop
        perform public._refund_shop_payment(v_shop);
    end loop;

    -- لو فيه كاش مدفوع، الفلوس اللي على المندوب تتحوّل على المنصة لحد التسوية.
    if v_money then
        perform public._write_off_cancelled_shop_cash(p_order_id);
    end if;
end $function$;

-- تنضيف اختبار الحمل: `placed` + مفيش مندوب + مفيش فلوس. ولو مش قادر يتأكد، ما يلغيش.
create or replace function public.load_test_recycle(p_limit integer default 200)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_n int := 0;
  v_skipped int := 0;
begin
  if v_me is null or not exists (select 1 from public.profiles where id = v_me and is_test) then
    raise exception 'LOAD_TEST_ONLY';
  end if;

  for v_id in
    select o.id
    from public.orders o
    join public.profiles p on p.id = o.customer_id
    where p.is_test
      and o.status = 'placed'
      and o.courier_id is null
      and o.assigned_at is null
      and o.last_courier_id is null
      and not public._order_money_moved(o.id)
    order by o.created_at
    limit greatest(1, least(coalesce(p_limit, 200), 500))
  loop
    perform public._system_cancel_order(v_id, 'تنضيف اختبار الحمل', 'placed', false);
    v_n := v_n + 1;
  end loop;

  -- أوردرات اختبار مش مؤهلة للتنضيف (مندوب ماسكها أو فلوس اتحركت) بتتساب،
  -- وبتتعدّ عشان الأداة تقول الرقم بدل ما تسكت.
  select count(*) into v_skipped
    from public.orders o
    join public.profiles p on p.id = o.customer_id
   where p.is_test
     and o.status not in ('delivered', 'cancelled', 'failed')
     and (o.courier_id is not null or o.status <> 'placed' or public._order_money_moved(o.id));
  if v_skipped > 0 then
    raise notice 'load_test_recycle: % test orders left untouched (courier or money)', v_skipped;
  end if;

  return v_n;
end $function$;

-- مهلة المحل ١٥ دقيقة: `placed` بس، ومفيش مندوب، وصفر فلوس — والحالة بتتأكد
-- تاني جوّه الإلغاء نفسه (لو بقى confirmed في نفس اللحظة، ما بيتلغيش).
create or replace function public.order_shop_timeout(p_minutes integer default 15)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
  v_n integer := 0;
begin
  for v_id in
    select o.id
      from public.orders o
     where o.status = 'placed'
       and o.courier_id is null
       and o.closed_at is null
       and o.created_at < now() - make_interval(mins => greatest(coalesce(p_minutes, 15), 1))
       and o.created_at > now() - interval '6 hours'
       and not public._order_money_moved(o.id)
     order by o.created_at
     limit 50
  loop
    perform public._system_cancel_order(
      v_id,
      'المحل ما ردش على الأوردر، فاتلغى. محصلش أي دفع، وتقدر تطلبه تاني بضغطة.',
      'placed',
      false);
    update public.orders
       set cancel_reason = 'المحل ما ردش على الأوردر، فاتلغى. محصلش أي دفع، وتقدر تطلبه تاني بضغطة.'
     where id = v_id
       and status = 'cancelled'
       and (cancel_reason is null or cancel_reason = '');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $function$;

-- قايمة «محتاج تسوية» للأوبس: أوردر اتلغى وفيه فلوس لسه مفتوحة على حد.
create or replace function public.ops_needs_settlement()
returns table (
  order_id uuid,
  code text,
  cancelled_at timestamptz,
  cancel_reason text,
  open_cents bigint,
  open_rows bigint,
  courier_id uuid,
  shops text
)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.is_ops() then
    raise exception 'OPS_ONLY';
  end if;
  return query
  select o.id,
         o.code,
         o.cancelled_at,
         o.cancel_reason,
         coalesce(sum(l.amount_cents) filter (where l.status = 'open'), 0)::bigint,
         count(l.id) filter (where l.status = 'open')::bigint,
         coalesce(o.last_courier_id, o.courier_id),
         (select string_agg(distinct coalesce(s.name, '—'), ' · ')
            from public.order_shops os
            left join public.shops s on s.id = os.shop_id
           where os.order_id = o.id)
    from public.orders o
    join public.cash_ledger l
      on l.order_id = o.id
     and l.kind in ('courier_paid_shop', 'courier_collected_customer')
   where o.status in ('cancelled', 'failed')
   group by o.id
  having count(l.id) filter (where l.status = 'open') > 0
   order by o.cancelled_at desc nulls last;
end $function$;

-- الأوردرات اللي اتلغت قبل الإصلاح وفيه فلوس لسه مفتوحة: السبب بيتغيّر،
-- والسبب الأصلي بيتسجّل في order_events قبل ما يتغيّر.
insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
select o.id, null, 'system', 'settlement_required', o.status, o.status,
       'cancel reason replaced · was: ' || coalesce(o.cancel_reason, '—')
         || ' · open cash: '
         || coalesce((select sum(l.amount_cents) from public.cash_ledger l
                       where l.order_id = o.id and l.status = 'open'
                         and l.kind in ('courier_paid_shop', 'courier_collected_customer')), 0)::text
         || ' cents'
  from public.orders o
 where o.status in ('cancelled', 'failed')
   and exists (select 1 from public.cash_ledger l
                where l.order_id = o.id and l.status = 'open'
                  and l.kind in ('courier_paid_shop', 'courier_collected_customer'));

update public.orders o
   set cancel_reason = 'إلغاء بعد دفع — محتاج تسوية'
 where o.status in ('cancelled', 'failed')
   and exists (select 1 from public.cash_ledger l
                where l.order_id = o.id and l.status = 'open'
                  and l.kind in ('courier_paid_shop', 'courier_collected_customer'));
