-- 0164: a courier at the door can raise his hand, and ops actually sees it.
--
-- Today the only needs_help path is order_flag_needs_help, which is ops-only and
-- refuses any order that is not 'ready' with no courier. So a courier who has
-- picked up and is standing in front of a customer who will not pay, or will not
-- give the code, has no way to flag the order. The app currently files a row in
-- app_errors, which is an error log, not an ops queue: nobody on shift is
-- watching it, and the order is not marked anywhere a human looks.
--
-- This adds the flag the courier needs, with a reason, and a push to ops. The ops
-- board already collects on_the_road orders that carry needs_help, so the order
-- shows up there with no app change once the column is set.

alter table public.orders
    add column if not exists needs_help_reason text,
    add column if not exists needs_help_by uuid references public.profiles(id);

create or replace function public.courier_flag_delivery_problem(
    p_order_id uuid,
    p_reason text)
returns void
language plpgsql
security definer
set search_path to 'public', 'net', 'pg_temp'
as $function$
declare
    v_order public.orders;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    -- المندوب صاحب الأوردر بس، وفي اللحظة اللي هو ماسك فيها الأكل فعلاً.
    if v_order.courier_id is distinct from auth.uid() then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;
    if v_order.status not in ('picking_up', 'delivering') then
        raise exception 'NOT_ON_THE_WAY';
    end if;
    if p_reason not in ('customer_wont_pay', 'customer_wont_give_code') then
        raise exception 'BAD_REASON';
    end if;

    update public.orders
       set needs_help = true,
           needs_help_at = now(),
           needs_help_reason = p_reason,
           needs_help_by = auth.uid(),
           updated_at = now()
     where id = p_order_id;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'courier', 'courier_needs_help', p_reason);

    perform public._notify_ops(
        format('مندوب محتاج تدخّل · #%s', v_order.code),
        case p_reason
            when 'customer_wont_pay' then 'العميل مش راضي يدفع، والمندوب واقف على الباب.'
            else 'العميل مش راضي يدّي كود التسليم، والمندوب واقف على الباب.'
        end,
        p_order_id);
end $function$;

revoke all on function public.courier_flag_delivery_problem(uuid, text) from public, anon;
grant execute on function public.courier_flag_delivery_problem(uuid, text) to authenticated;

-- The app side is already live and calls this function the moment it exists; the
-- two buttons on the courier's post-pickup screen will start flagging the order
-- instead of filing an error row.
--
-- Worth deciding with the ops side: when the flag is raised, the order stays
-- with the courier (correct: he is holding the food). Ops then either talks the
-- customer round, or force-cancels with the courier-fee flag, which already pays
-- him back for what he laid out plus his fee.

notify pgrst, 'reload schema';
