-- The ops review queue carried 27 password-reset requests from one number that is
-- not even an account, and nothing was going to stop the next flood.
--
-- He approved clearing them and capping how many one number can queue in a day.
-- The cap stays silent on purpose: the form answers the same way whether a number
-- exists or not, so a capped request must not look different either.

delete from public.password_reset_requests where phone = '+6504992804';

create or replace function public.request_password_reset(p_phone text)
returns void
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $function$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_profile uuid;
    v_today integer;
begin
    if v_phone is null then
        return;
    end if;

    select count(*) into v_today
      from public.password_reset_requests
     where phone = v_phone
       and created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
    if v_today >= 3 then
        return;
    end if;

    select id into v_profile from public.profiles where public.normalize_phone(phone) = v_phone limit 1;
    insert into public.password_reset_requests (phone, profile_id)
    values (v_phone, v_profile);
end $function$;

grant execute on function public.request_password_reset(text) to anon, authenticated;
