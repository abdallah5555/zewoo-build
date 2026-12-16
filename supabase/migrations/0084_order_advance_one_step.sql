-- _order_advance moves an order one step per call. A shop rejecting or dropping
-- can clear the last pending stop in the same call that leaves every remaining
-- stop ready, so the order stopped at 'confirmed' and never reached
-- 'ready'/'assigned': a courier could claim it but order_shop_pickup refused with
-- ORDER_NOT_IN_PICKUP_confirmed, and nothing would ever advance it again.
-- Re-run the advance once after the placed -> confirmed step so it lands on the
-- right state in the same call. Everything else is unchanged.

create or replace function public._order_advance(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_status   text;
    v_next     text;
    v_pending  integer;
    v_left     integer;
    v_notready integer;
begin
    select status into v_status from public.orders where id = p_order_id for update;
    if not found then return; end if;

    if v_status = 'placed' then
        select count(*) filter (where status = 'pending'),
               count(*) filter (where status not in ('dropped', 'rejected'))
          into v_pending, v_left
          from public.order_shops where order_id = p_order_id;

        if v_left = 0 then
            perform public._system_cancel_order(p_order_id, 'no shops left in the basket');
        elsif v_pending = 0 then
            update public.orders
               set status = 'confirmed', updated_at = now()
             where id = p_order_id and status = 'placed';
            insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
            values (p_order_id, auth.uid(), 'system', 'order_confirmed', 'placed', 'confirmed',
                    'auto: every remaining shop accepted');
            -- the same call may have left every remaining stop ready
            perform public._order_advance(p_order_id);
        end if;

    elsif v_status = 'confirmed' then
        select count(*) into v_notready from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected', 'ready');
        if v_notready = 0 then
            select case when courier_id is not null then 'assigned' else 'ready' end
              into v_next from public.orders where id = p_order_id;
            v_next := coalesce(v_next, 'ready');
            update public.orders
               set status = v_next, ready_at = now(), updated_at = now()
             where id = p_order_id and status = 'confirmed';
            insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
            values (p_order_id, auth.uid(), 'system', 'order_' || v_next, 'confirmed', v_next,
                    'auto: every remaining shop ready');
        end if;
    end if;
end $function$;
