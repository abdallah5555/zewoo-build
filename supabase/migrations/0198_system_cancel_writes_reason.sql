-- الأوردر اللي الساعة قفلته كان السبب بيتكتب في order_events بس، و orders.cancel_reason
-- بيفضل فاضي. النتيجة: لوحة المحل بتعرض «اتلغى» من غير سبب، والمحل اللي ساب التابلت
-- ومردش ما بيتعلمش ليه خسر الأوردر. بنكتب نفس الملاحظة على الأوردر كمان.
create or replace function public._system_cancel_order(p_order_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_status text;
begin
    select status into v_status from public.orders where id = p_order_id for update;
    if not found then return; end if;
    if v_status in ('delivered', 'cancelled', 'failed') then return; end if;

    update public.orders
       set status = 'cancelled',
           closed_at = now(),
           updated_at = now(),
           cancel_reason = coalesce(cancel_reason, nullif(btrim(p_note), ''))
     where id = p_order_id;
    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null;

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, auth.uid(), 'system', 'order_cancelled', v_status, 'cancelled', p_note);
end $function$;
