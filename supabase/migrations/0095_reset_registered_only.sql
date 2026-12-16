-- He wants the reset form to refuse a number that is not an account, and to say so
-- plainly. That gives up the old "same answer for everyone" rule on purpose, and
-- the daily cap from 0094 stays: a number cannot flood the ops screen.

create or replace function public.request_password_reset(p_phone text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_profile uuid;
    v_today integer;
begin
    if v_phone is null then
        raise exception 'PHONE_NOT_REGISTERED';
    end if;

    select id into v_profile from public.profiles where public.normalize_phone(phone) = v_phone limit 1;
    if v_profile is null then
        raise exception 'PHONE_NOT_REGISTERED';
    end if;

    select count(*) into v_today
      from public.password_reset_requests
     where phone = v_phone
       and created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
    if v_today >= 3 then
        raise exception 'RESET_ALREADY_REQUESTED';
    end if;

    insert into public.password_reset_requests (phone, profile_id)
    values (v_phone, v_profile);
end $function$;

grant execute on function public.request_password_reset(text) to anon, authenticated;
