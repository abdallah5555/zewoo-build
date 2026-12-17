-- 0320 — «مش قادر أوصل» لازم يعمل تنبيه أوبس حقيقي، مش بوش بس.
--
-- ليه: `courier_cant_reach` كانت بتبعت بوش (`_notify_ops`) وتكتب في تيليجرام
-- (`_ops_tg_enqueue`)، بس **ما كانتش بتزوّد `ops_alert_count`** — والعدّاد ده
-- هو اللي لوحة الأوبس بتقراه. النتيجة اللي الـQA شافها: أوردر `delivering`،
-- `needs_help = true`، مندوب ماسك ٤٦ جنيه، و`ops_alert_count = 0` — يعني
-- الأوردر مش ظاهر كتنبيه في اللوحة، ومحدش بيتحرك غير لو حد فتح الدفتر صدفة.
--
-- التغيير: نفس دالة مسار التأخير (`_order_delivering_clock`): العدّاد يزيد
-- واحد، ويتكتب حدث `ops_alert` بفاعل `system`. الحالة والمندوب ما بيتغيّروش —
-- القرار للأوبس، ومفيش لمس لأي فلوس.
--
-- اتثبت في transaction (مُرجع): `alerts 0 → 1`، حدث `ops_alert`، والحالة فضلت
-- `delivering` و`needs_help = true` و`needs_help_reason = 'العميل مش بيرد'`.

CREATE OR REPLACE FUNCTION public.courier_cant_reach(p_order_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
           updated_at        = now(),
           -- 0320: عدّاد تنبيه الأوبس. قبله كان البوش بيتبعت والعدّاد يفضل صفر،
           -- فلوحة الأوبس ما كانتش بتعرف إن فيه أوردر محتاج تدخّل.
           ops_alert_count   = coalesce(ops_alert_count, 0) + 1
     where id = p_order_id;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'courier', 'courier_cant_reach', v_reason);
    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, null, 'system', 'ops_alert',
            'تنبيه أوبس: مندوب ماسك الأوردر ومش قادر يوصّل — القرار للأوبس.');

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
end $function$
