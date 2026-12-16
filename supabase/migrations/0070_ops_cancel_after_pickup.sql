-- 0070: إلغاء الأوردر بعد الاستلام (صلاحية الأوبس) + "خلصت" بتوقف البوت.
--
-- ١. order_transition بيمنع أي إلغاء بعد ما المندوب يستلم (ALREADY_PICKED_UP_CANNOT_CANCEL)،
--    وده صح للعميل وللمحل. بس الأوبس كان مالوش أي مخرج لما المشكلة بتحصل بعد الاستلام.
--    الدالة الجديدة ops_force_cancel_order بتدي الأوبس المخرج ده، بسبب إجباري،
--    وبتحدد الفلوس على كل ناحية بنفس قواعد النظام الموجودة:
--      · رسوم التوصيل: المندوب مشي المشوار، فالنظام بيدفعله الرسوم (صف earning مفتوح)
--        إلا لو الأوبس قال متدفعوش. لو كان قبضها كاش من العميل، الصف مسوّى أصلاً.
--      · محل كاش: المندوب دفع للمحل كاش وقت الاستلام، فالصف بيفضل مفتوح
--        (courier_paid_shop) وده اللي شاشة الفلوس بترجّعه له (ops_reimburse_cancelled_pickups).
--      · محل وليت: العميل حوّل للمحل، فبنعلّم الدفع refunded (_refund_shop_payment)
--        والأوبس بيرجّع الفلوس للعميل، والمحل بيفضل معاه التحويل.
--      · العميل اللي دفع كاش في إيده للمندوب: مفيش إلغاء في الحالة دي،
--        لازم الأوردر يتقفل delivered/failed من الشاشة.
--
-- ٢. "خلصت" في الانبوكس كانت بتعلّم المحادثة بس والبوت بيفضل يرد. بقت بتوقف
--    البوت زي ما رد إنسان بيعمل بالظبط (handler = 'human').

begin;

-- ------------------------------------------------------------------ ١. الإلغاء

create or replace function public.ops_force_cancel_order(
    p_order_id uuid,
    p_note text,
    p_pay_courier_fee boolean default true
) returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_order      public.orders;
    v_shop       record;
    v_picked     integer := 0;
    v_cash_in    integer := 0;
    v_refunded   integer := 0;
    v_owed_back  integer := 0;
    v_fee        integer := 0;
begin
    perform public._ops_guard();
    if p_note is null or length(btrim(p_note)) < 3 then raise exception 'NOTE_REQUIRED'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.status in ('delivered', 'cancelled', 'failed') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    select count(*) into v_picked
      from public.order_shops where order_id = p_order_id and picked_up_at is not null;

    -- لسه محدش استلم: الإلغاء العادي بكل شروطه.
    if v_picked = 0 and v_order.status in ('placed', 'confirmed', 'ready', 'assigned') then
        return public.order_transition(p_order_id, 'cancelled', btrim(p_note));
    end if;

    -- العميل دفع كاش في إيد المندوب: ده مش إلغاء، ده أوردر لازم يتقفل delivered/failed.
    select count(*) into v_cash_in
      from public.order_shops
     where order_id = p_order_id and payment_status = 'cash_collected';
    if v_cash_in > 0 then raise exception 'CASH_ALREADY_COLLECTED'; end if;

    for v_shop in
        select * from public.order_shops
         where order_id = p_order_id and status <> 'dropped'
    loop
        if v_shop.payment_method = 'wallet'
           and v_shop.payment_status in ('transfer_claimed', 'transfer_confirmed') then
            perform public._refund_shop_payment(v_shop.id);
            v_refunded := v_refunded + v_shop.subtotal_cents;
        elsif v_shop.payment_method = 'cash'
              and v_shop.payment_status = 'cash_paid_to_shop' then
            v_owed_back := v_owed_back + v_shop.subtotal_cents;
        end if;
    end loop;

    if p_pay_courier_fee and v_order.courier_id is not null and v_order.delivery_fee_cents > 0 then
        v_fee := v_order.delivery_fee_cents;
        insert into public.cash_ledger (order_id, courier_id, kind, amount_cents, status, note)
        values (p_order_id, v_order.courier_id, 'courier_delivery_earning', v_fee, 'open',
                'delivery fee on an order cancelled after pickup, paid by the platform')
        on conflict (order_id) where kind = 'courier_delivery_earning' do nothing;
    end if;

    update public.orders
       set status = 'cancelled',
           closed_at = now(),
           updated_at = now(),
           needs_help = false,
           needs_help_at = null
     where id = p_order_id;

    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null;

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, auth.uid(), 'ops', 'order_cancelled_after_pickup',
            v_order.status, 'cancelled', btrim(p_note));

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'ops', 'cancel_money_settled',
            format('courier fee %s · cash paid back to courier %s · refunded to customer %s (piastres)',
                   v_fee, v_owed_back, v_refunded));

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $$;

revoke all on function public.ops_force_cancel_order(uuid, text, boolean) from public, anon;
grant execute on function public.ops_force_cancel_order(uuid, text, boolean) to authenticated;

-- سبب الإلغاء كما يشوفه العميل (وكمان المندوب والمحل صاحب الأوردر).
create or replace function public.order_cancel_reason(p_order_id uuid)
returns text
language sql stable security definer set search_path = public, pg_temp
as $$
    select e.note
      from public.order_events e
     where e.order_id = p_order_id
       and e.to_state = 'cancelled'
       and (public.is_ops() or public.can_see_order(p_order_id))
     order by e.created_at desc
     limit 1
$$;

revoke all on function public.order_cancel_reason(uuid) from public, anon;
grant execute on function public.order_cancel_reason(uuid) to authenticated;

-- ------------------------------------------------------ ٢. "خلصت" بتوقف البوت

create or replace function public.ops_wa_set_state(p_phone text, p_state text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_row   public.whatsapp_conversations;
begin
    perform public._ops_guard();
    if p_state not in ('open', 'done') then raise exception 'BAD_STATE'; end if;

    -- "خلصت" معناها إن حد خلّص المحادثة، فالبوت يقف عليها زي ما بيقف لما إنسان يرد.
    -- فتحها تاني مش بيرجّع البوت لوحده؛ الرجوع للبوت زر صريح ("رجّعها للبوت").
    update public.whatsapp_conversations
       set state = p_state,
           handler = case when p_state = 'done' then 'human' else handler end,
           unread_count = case when p_state = 'done' then 0 else unread_count end,
           updated_at = now()
     where wa_phone = v_phone
    returning * into v_row;

    if not found then raise exception 'CONVERSATION_NOT_FOUND'; end if;
    return to_jsonb(v_row);
end $fn$;

revoke all on function public.ops_wa_set_state(text, text) from public, anon;
grant execute on function public.ops_wa_set_state(text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
