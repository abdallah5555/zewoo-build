-- 0079 من شاشة الأوبس: التحويل يتقفل لما حد يتكلم مع العميل.
create or replace function public.ops_wa_handoff_set(p_id bigint, p_status text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row public.wa_handoffs;
begin
  perform public._ops_guard();
  if p_status not in ('open','taken','done') then
    raise exception 'حالة غير معروفة: %', p_status;
  end if;
  update public.wa_handoffs
     set status   = p_status,
         taken_by = case when p_status = 'open' then null else auth.uid() end,
         taken_at = case when p_status = 'open' then null else now() end,
         closed_at = case when p_status = 'done' then now() else null end
   where id = p_id
  returning * into v_row;
  if v_row.id is null then raise exception 'مفيش تحويل بالرقم ده'; end if;
  return to_jsonb(v_row);
end $$;

revoke all on function public.ops_wa_handoff_set(bigint, text) from anon;
grant execute on function public.ops_wa_handoff_set(bigint, text) to authenticated, service_role;
notify pgrst, 'reload schema';
