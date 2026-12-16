-- Step one of the reset screen: is this number + code right? Nothing is changed.
-- Same rules as reset_password_with_code: five wrong codes lock it and ops takes
-- over. The final step still sends the code again, so the password change itself
-- is checked on the server, not on what the screen remembers.
create or replace function public.check_recovery_code(p_phone text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_phone   text := public.normalize_phone(p_phone);
    v_profile public.profiles;
    v_lock    public.recovery_locks;
    v_left    integer;
begin
    if v_phone is null then raise exception 'PHONE_NOT_REGISTERED'; end if;

    select * into v_profile from public.profiles where public.normalize_phone(phone) = v_phone limit 1;
    if not found then raise exception 'PHONE_NOT_REGISTERED'; end if;

    select * into v_lock from public.recovery_locks where phone = v_phone for update;
    if found and v_lock.locked_at is not null then
        return jsonb_build_object('ok', false, 'error', 'RECOVERY_LOCKED');
    end if;

    if v_profile.recovery_code_hash is null then raise exception 'NO_RECOVERY_CODE'; end if;

    if p_code is null or extensions.crypt(btrim(p_code), v_profile.recovery_code_hash) <> v_profile.recovery_code_hash then
        insert into public.recovery_locks (phone, wrong_count, last_try_at)
        values (v_phone, 1, now())
        on conflict (phone) do update
           set wrong_count = public.recovery_locks.wrong_count + 1,
               last_try_at = now()
        returning * into v_lock;

        if v_lock.wrong_count >= 5 then
            update public.recovery_locks set locked_at = now() where phone = v_phone;
            insert into public.password_reset_requests (phone, profile_id, note)
            values (v_phone, v_profile.id, 'recovery locked after 5 wrong codes');
            return jsonb_build_object('ok', false, 'error', 'RECOVERY_LOCKED');
        end if;

        v_left := 5 - v_lock.wrong_count;
        return jsonb_build_object('ok', false, 'error', 'WRONG_RECOVERY_CODE', 'left', v_left);
    end if;

    return jsonb_build_object('ok', true);
end $function$;

grant execute on function public.check_recovery_code(text, text) to anon, authenticated;
