-- 0061 رقم الانتظار لازم يبقى موبايل مصري فعلا: +20 وعشره أرقام.
-- قبل كده رقم طويل متلزق ورا رقم تاني كان بيتقبل زي ما هو.

create or replace function public.join_waitlist(p_phone text, p_source text default 'site')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_phone  text := public.normalize_phone(p_phone);
    v_added  boolean := false;
    v_source text := nullif(btrim(coalesce(p_source, '')), '');
begin
    if v_phone is null or v_phone !~ '^\+20[0-9]{10}$' then
        raise exception 'BAD_PHONE';
    end if;

    insert into public.app_waitlist (phone, source)
    values (v_phone, coalesce(v_source, 'site'))
    on conflict (phone) do nothing;

    v_added := found;

    return jsonb_build_object('ok', true, 'already', not v_added, 'phone', v_phone);
end $$;

revoke all on function public.join_waitlist(text, text) from public;
grant execute on function public.join_waitlist(text, text) to anon;
grant execute on function public.join_waitlist(text, text) to authenticated;

notify pgrst, 'reload schema';
