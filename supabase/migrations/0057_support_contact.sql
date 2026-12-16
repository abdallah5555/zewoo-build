-- 0057 help: one place for support, and the admin WhatsApp stays server-side
create or replace function public.support_contact(p_name text default null, p_role text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_who  text := nullif(btrim(coalesce(p_name, '')), '');
    v_role text := nullif(btrim(coalesce(p_role, '')), '');
    v_text text;
begin
    v_text := 'مرحبا، أنا ' || coalesce(v_who, 'مستخدم')
           || case when v_role is not null then ' (' || v_role || ')' else '' end
           || ' ومحتاج مساعدة في تطبيق دليفري.';
    return jsonb_build_object(
        'facebook', 'https://www.facebook.com/profile.php?id=61597011974488',
        'whatsapp', 'https://wa.me/201501600192?text=' || replace(v_text, ' ', '%20'));
end $$;

revoke all on function public.support_contact(text, text) from public;
grant execute on function public.support_contact(text, text) to authenticated;
grant execute on function public.support_contact(text, text) to anon;
notify pgrst, 'reload schema';
