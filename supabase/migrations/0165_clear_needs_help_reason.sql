-- 0165: قافل الإشارة لازم يقفل السبب واللي رفعها كمان.
--
-- 0164 ضاف needs_help_reason و needs_help_by. الدالة اللي بتشيل الإشارة
-- (ops_clear_needs_help) كانت بتشيل needs_help و needs_help_at بس، فالأوردر
-- يفضل شايل «العميل مش راضي يدفع» ومين رفعها بعد ما المشكلة اتحلّت. ده كلام
-- غلط في السجل، فلازم يتشال مع الإشارة.

create or replace function public.ops_clear_needs_help(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    update public.orders
       set needs_help = false,
           needs_help_at = null,
           needs_help_reason = null,
           needs_help_by = null,
           updated_at = now()
     where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'ops', 'needs_help_cleared', 'seen by ops');
end $function$;
