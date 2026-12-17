-- 0321 — مسار حل «المندوب مش قادر يوصّل» من الأوبس.
--
-- افتراض الفلوس (main، ١٧ ديسمبر — **افتراض لحد ما يتقرر مع صاحب المشروع**):
--   ١. المندوب حاول مرتين واستنى ١٠ دقايق.
--   ٢. مفيش رد → الأوردر يرجع للمحل، والمحل يرجّع للمندوب الـ٢٥ اللي دفعها.
--   ٣. المندوب ما ياخدش أجرة التوصيل، والعميل ما يدفعش حاجة (فلوسه ترجع له).
--   ٤. اللي بيخسر = المحل (تكلفة الأكل). المنصة ما تتحملش فلوس وما تاخدش عمولة.
--
-- مفيش تصفية تلقائية: الدالة دي بتتنفذ **بدوسة أوبس** بس (`my_role() = 'ops'`)،
-- وكل صف بتكتبه بفاعل الأوبس وسبب مكتوب. مفيش cron بينادي عليها.

create or replace function public.ops_resolve_cant_reach(
  p_order_id uuid,
  p_decision text,
  p_note text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order   public.orders;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_rows    jsonb := '[]'::jsonb;
  v_paid    integer := 0;
  v_collect integer := 0;
  v_earn    integer := 0;
  r         record;
begin
  if public.my_role() <> 'ops' then
    raise exception 'NOT_ALLOWED';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if not coalesce(v_order.needs_help, false) then
    raise exception 'ORDER_NOT_NEEDS_HELP';
  end if;
  if v_order.status not in ('picking_up', 'delivering') then
    raise exception 'NOT_ON_THE_WAY';
  end if;
  if p_decision not in ('return_to_shop', 'deliver_tomorrow') then
    raise exception 'BAD_DECISION';
  end if;

  if p_decision = 'deliver_tomorrow' then
    update public.orders
       set needs_help = false,
           needs_help_reason = coalesce(v_note, needs_help_reason),
           updated_at = now()
     where id = p_order_id;
    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'ops', 'ops_resolved_deliver_tomorrow',
            coalesce(v_note, 'الأوبس قررت: التسليم بكرة'));
    return jsonb_build_object('decision', p_decision, 'rows', v_rows);
  end if;

  -- ── ترجيع للمحل ─────────────────────────────────────────────────────────
  -- ١) المحل بيرجّع للمندوب اللي دفعه (الصف بيتقفل).
  for r in
    select id, amount_cents from public.cash_ledger
     where order_id = p_order_id and kind = 'courier_paid_shop' and status = 'open'
  loop
    update public.cash_ledger
       set status = 'settled', settled_at = now(), settled_by = auth.uid(),
           note = coalesce(nullif(btrim(coalesce(note, '')), '') || ' · ', '') ||
                  'الأوبس: المحل رجّع المبلغ للمندوب بعد رجوع الأوردر'
     where id = r.id;
    v_paid := v_paid + r.amount_cents;
    v_rows := v_rows || jsonb_build_object('kind', 'courier_paid_shop', 'amount_cents', r.amount_cents, 'action', 'settled');
  end loop;

  -- ٢) المندوب بيرجّع للعميل اللي قبضه منه (الصف بيتقفل بردّه).
  for r in
    select id, amount_cents from public.cash_ledger
     where order_id = p_order_id and kind = 'courier_collected_customer' and status = 'open'
  loop
    update public.cash_ledger
       set status = 'settled', settled_at = now(), settled_by = auth.uid(),
           note = coalesce(nullif(btrim(coalesce(note, '')), '') || ' · ', '') ||
                  'الأوبس: رجّع للعميل بعد رجوع الأوردر للمحل'
     where id = r.id;
    v_collect := v_collect + r.amount_cents;
    v_rows := v_rows || jsonb_build_object('kind', 'courier_collected_customer', 'amount_cents', r.amount_cents, 'action', 'settled');
  end loop;

  -- ٣) أجرة التوصيل مش مستحقة: الصف بيتقفل بملاحظة إنها اتلغت، ومش بيتحول لفلوس.
  for r in
    select id, amount_cents from public.cash_ledger
     where order_id = p_order_id and kind = 'courier_delivery_earning' and status = 'open'
  loop
    update public.cash_ledger
       set status = 'settled', settled_at = now(), settled_by = auth.uid(),
           note = coalesce(nullif(btrim(coalesce(note, '')), '') || ' · ', '') ||
                  'الأوبس: أجرة التوصيل مش مستحقة — الأوردر رجع للمحل'
     where id = r.id;
    v_earn := v_earn + r.amount_cents;
    v_rows := v_rows || jsonb_build_object('kind', 'courier_delivery_earning', 'amount_cents', r.amount_cents, 'action', 'settled_not_due');
  end loop;

  -- ٤) الأوردر نفسه: مقفول كمرتجع، مش «اتسلّم».
  update public.orders
     set status = 'cancelled',
         needs_help = false,
         needs_help_reason = coalesce(v_note, needs_help_reason),
         updated_at = now()
   where id = p_order_id;

  insert into public.order_events (order_id, actor_id, actor_role, event, note)
  values (p_order_id, auth.uid(), 'ops', 'ops_resolved_return_to_shop',
          coalesce(v_note, 'الأوبس قررت: الأوردر يرجع للمحل'));

  return jsonb_build_object(
    'decision', p_decision,
    'shop_returned_cents', v_paid,
    'customer_refunded_cents', v_collect,
    'delivery_fee_waived_cents', v_earn,
    'rows', v_rows);
end $$;

comment on function public.ops_resolve_cant_reach(uuid, text, text) is
  'قرار الأوبس في «المندوب مش قادر يوصّل»: ترجيع للمحل (مع تصفية الكاش بفاعل ops) أو تسليم بكرة (0321).';
