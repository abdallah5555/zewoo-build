-- 0301 · «مش قادر أوصل» ما بيلغيش الأوردر: بيروح للأوبس وهي اللي تقرر
--
-- اللي كان بيحصل: زرار «بلّغ إنك مش قادر تكمّل» في سلة المندوب كان بينادي
-- `order_transition(id, 'failed', reason)` — يعني الأوردر بيبقى `failed` في نفس
-- اللحظة، والمندوب بيتملّى `courier_id` بيتشال، ومفيش تنبيه أوبس، والعميل
-- بيشوف «اتلغى». والمحل يكون طبخ الأكل والمندوب يكون دفع له كاش.
--
-- القرار (١٧ ديسمبر): الدوسة دي إشارة استغاثة، مش إلغاء.
--   • الأوردر بيفضل على حالته، والمندوب بيفضل مسؤول عنه.
--   • `needs_help = true` + السبب اللي اختاره في `needs_help_reason` و`delay_reason`.
--   • تنبيه أوبس فوري: نفس قناتين `_order_delivering_clock` (تليجرام + بوش).
--   • مفيش أي حركة على `cash_ledger` ولا على الحالة.
--   • `failed` تفضل حاجة الأوبس بتختارها بإيدها من شاشة «حلّ الأوردر».
--
-- الدالة القديمة `courier_flag_delivery_problem` (العميل مش راضي يدفع / يدّي
-- الكود) سايبينها زي ما هي. دي دالة جديدة مستقلة عشان ما نغيّرش عقد القديمة.

create or replace function public.courier_cant_reach(p_order_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_order  public.orders;
    v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    -- المندوب صاحب الأوردر بس، وفي اللحظة اللي هو ماسك الأكل فيها.
    if v_order.courier_id is distinct from auth.uid() then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;
    if v_order.status not in ('picking_up', 'delivering') then
        raise exception 'NOT_ON_THE_WAY';
    end if;
    if v_reason is null then raise exception 'BAD_REASON'; end if;

    -- الحالة والمندوب ما بيتغيّروش: هو لسه المسؤول لحد ما الأوبس تقرر.
    update public.orders
       set needs_help        = true,
           needs_help_at     = now(),
           needs_help_reason = v_reason,
           needs_help_by     = auth.uid(),
           delay_reason      = v_reason,
           delay_reason_at   = now(),
           updated_at        = now()
     where id = p_order_id;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'courier', 'courier_cant_reach', v_reason);

    -- تنبيه أوبس فوري — نفس القناتين اللي المؤقّت بيستخدمهم بعد ٣٥ دقيقة.
    perform public._notify_ops(
        format('مندوب مش قادر يوصّل · #%s', v_order.code),
        v_reason,
        p_order_id);
    perform public._ops_tg_enqueue(
        format('🛑 مندوب مش قادر يوصّل · #%s — %s (الحالة %s، المندوب %s)',
               v_order.code, v_reason, v_order.status, auth.uid()));

    return jsonb_build_object(
        'order_id', p_order_id,
        'status',   v_order.status,
        'needs_help', true,
        'reason',   v_reason,
        'courier_id', v_order.courier_id);
end $function$;

revoke all on function public.courier_cant_reach(uuid, text) from public;
grant execute on function public.courier_cant_reach(uuid, text) to authenticated;
