-- 0080 خطوة العنوان بتتأكد قبل ما تتحفظ. قبل كده أي كلام طويل والعميل فاتح سلة
-- كان بيتحفظ كعنوان، فسؤال زي "عايز أضيف عنوان جديد" كان بيتخزن عنوان الشارع.

alter table public.whatsapp_sessions
  add column if not exists pending_address text;

-- البوت بيعرض العنوان وبيستنى تأكيد.
create or replace function public.wa_address_offer(p_phone text, p_text text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone text := public.normalize_phone(p_phone);
  v_text  text := btrim(coalesce(p_text, ''));
begin
  if v_text = '' then
    return jsonb_build_object('ok', false, 'reason', 'EMPTY');
  end if;
  update public.whatsapp_sessions
     set pending_address = v_text, step = 'address_confirm', updated_at = now()
   where wa_phone = v_phone;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'NO_SESSION');
  end if;
  return jsonb_build_object('ok', true, 'text', v_text);
end $$;

-- أيوه أو لأ. لو أيوه بيتحفظ ويخرج من الخطوة، لو لأ بيتشال ويسأله تاني.
create or replace function public.wa_address_take(p_phone text, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone   text := public.normalize_phone(p_phone);
  v_pending text;
begin
  select pending_address into v_pending
    from public.whatsapp_sessions where wa_phone = v_phone;

  if coalesce(btrim(v_pending), '') = '' then
    update public.whatsapp_sessions set step = 'menu', updated_at = now() where wa_phone = v_phone;
    return jsonb_build_object('ok', false, 'reason', 'NOTHING_PENDING');
  end if;

  if p_accept then
    perform public.wa_set_address(v_phone, v_pending, null, null);
    update public.whatsapp_sessions
       set pending_address = null, step = 'menu', updated_at = now()
     where wa_phone = v_phone;
    return jsonb_build_object('ok', true, 'text', v_pending);
  end if;

  update public.whatsapp_sessions
     set pending_address = null, step = 'address', updated_at = now()
   where wa_phone = v_phone;
  return jsonb_build_object('ok', true, 'text', null);
end $$;

-- العميل كتب حاجة تانية خالص: الخطوة تتشال والرسالة تتعامل عادي.
create or replace function public.wa_address_cancel(p_phone text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone text := public.normalize_phone(p_phone);
begin
  update public.whatsapp_sessions
     set pending_address = null,
         step = case when step = 'address_confirm' then 'menu' else step end,
         updated_at = now()
   where wa_phone = v_phone;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.wa_address_offer(text, text) from anon, authenticated;
revoke all on function public.wa_address_take(text, boolean) from anon, authenticated;
revoke all on function public.wa_address_cancel(text) from anon, authenticated;
grant execute on function public.wa_address_offer(text, text) to service_role;
grant execute on function public.wa_address_take(text, boolean) to service_role;
grant execute on function public.wa_address_cancel(text) to service_role;

notify pgrst, 'reload schema';
