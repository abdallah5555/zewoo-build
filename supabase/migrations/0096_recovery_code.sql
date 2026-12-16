-- He settled recovery himself: the customer picks a recovery code at signup, and
-- the reset screen is number plus that code. Five wrong codes lock the path and
-- hand it to a human instead of letting the guess go on.

alter table public.profiles add column if not exists recovery_code_hash text;
alter table public.profiles add column if not exists recovery_set_at timestamptz;

create table if not exists public.recovery_locks (
    phone       text primary key,
    wrong_count integer not null default 0,
    locked_at   timestamptz,
    last_try_at timestamptz not null default now()
);

alter table public.recovery_locks enable row level security;
revoke all on table public.recovery_locks from public, anon, authenticated;

-- He picks it, so it is stored hashed and never shown again.
create or replace function public.set_my_recovery_code(p_code text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid  uuid := auth.uid();
    v_code text := btrim(coalesce(p_code, ''));
    v_phone text;
begin
    if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if v_code = '' then raise exception 'RECOVERY_CODE_REQUIRED'; end if;
    if not (v_code ~ '^[0-9]{4}$' or v_code ~ '^[^[:space:]]{4,30}$') then
        raise exception 'RECOVERY_CODE_FORMAT';
    end if;

    update public.profiles
       set recovery_code_hash = extensions.crypt(v_code, extensions.gen_salt('bf')),
           recovery_set_at = now()
     where id = v_uid;

    select public.normalize_phone(phone) into v_phone from public.profiles where id = v_uid;
    if v_phone is not null then
        delete from public.recovery_locks where phone = v_phone;
    end if;
end $function$;

grant execute on function public.set_my_recovery_code(text) to authenticated;

create or replace function public.my_recovery_state()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select jsonb_build_object(
        'has_code', (recovery_code_hash is not null),
        'set_at', recovery_set_at)
      from public.profiles where id = auth.uid();
$function$;

grant execute on function public.my_recovery_state() to authenticated;

-- Number plus the code he chose, then a new password. Five wrong codes lock it.
create or replace function public.reset_password_with_code(p_phone text, p_code text, p_new_password text)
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

        -- The count has to survive, so nothing here raises: a raise would roll the
        -- bookkeeping back and every try would look like the first one.
        if v_lock.wrong_count >= 5 then
            update public.recovery_locks set locked_at = now() where phone = v_phone;
            insert into public.password_reset_requests (phone, profile_id, note)
            values (v_phone, v_profile.id, 'recovery locked after 5 wrong codes');
            return jsonb_build_object('ok', false, 'error', 'RECOVERY_LOCKED');
        end if;

        v_left := 5 - v_lock.wrong_count;
        return jsonb_build_object('ok', false, 'error', 'WRONG_RECOVERY_CODE', 'left', v_left);
    end if;

    if p_new_password is null or length(p_new_password) < 6 then
        raise exception 'PASSWORD_TOO_SHORT';
    end if;

    update auth.users
       set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
           updated_at = now()
     where id = v_profile.id;

    delete from public.recovery_locks where phone = v_phone;
    update public.password_reset_requests set status = 'done'
     where phone = v_phone and status = 'open';

    return jsonb_build_object('ok', true);
end $function$;

grant execute on function public.reset_password_with_code(text, text, text) to anon, authenticated;
