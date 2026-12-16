-- ---------- ١٣. تأكيد الرقم من واتساب ----------
-- A number is proven by the person sending a short code to the business number
-- from their own WhatsApp. Confirmation is free, never blocks sign-up, and is
-- required at the first action that needs a working number (first order for a
-- customer, first pickup for a courier). Shops keep their review gate.
--
-- Applied to the project on 7 December: table, columns, the guard trigger, the
-- two client-facing RPCs and the service-role-only confirm function.

create table if not exists public.number_verifications (
    id uuid primary key default gen_random_uuid(),
    profile_id uuid not null references public.profiles (id) on delete cascade,
    phone text not null,                 -- digits only, E.164 without the plus
    code text not null,                  -- short code the person sends on WhatsApp
    status text not null default 'pending', -- pending | confirmed | replaced
    wamid text,                          -- the inbound message this code arrived on
    wa_user_id text,                     -- Meta's business-scoped user id, when it sends one
    proven_by text,                      -- whatsapp_code | ops_call
    confirmed_by uuid references public.profiles (id),
    created_at timestamptz not null default now(),
    expires_at timestamptz not null default now() + interval '30 minutes',
    confirmed_at timestamptz
);

-- No policies on purpose: only the security-definer functions below and the
-- service role ever touch this table. RLS on and nothing granted keeps a client
-- from reading another person's code.
alter table public.number_verifications enable row level security;

-- Meta retries a delivery for up to seven days, so one wamid may arrive many
-- times. The unique index is what makes the webhook idempotent.
create unique index if not exists number_verifications_wamid_idx
    on public.number_verifications (wamid)
 where wamid is not null;

create index if not exists number_verifications_profile_idx
    on public.number_verifications (profile_id, status);

alter table public.profiles add column if not exists number_proven_by text;
alter table public.profiles add column if not exists number_confirmed_by uuid references public.profiles (id);
alter table public.profiles add column if not exists number_confirmed_at timestamptz;

-- Only the webhook (service role) or an ops member may move number_confirmed.
-- Today the owner can write their own profiles row, so without this a signed-in
-- app could simply set the flag itself.
create or replace function public.guard_number_confirmed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if new.number_confirmed is distinct from old.number_confirmed
       and auth.uid() is not null
       and not exists (
           select 1 from public.profiles p
            where p.id = auth.uid() and p.role = 'ops'
       ) then
        raise exception 'NUMBER_CONFIRMED_IS_NOT_YOURS_TO_SET';
    end if;
    return new;
end $$;

drop trigger if exists profiles_guard_number_confirmed on public.profiles;
create trigger profiles_guard_number_confirmed
    before update on public.profiles
    for each row execute function public.guard_number_confirmed();

-- The app asks for a code. It never learns whether the number is on WhatsApp,
-- it just gets a code and a link with the code already in the message.
create or replace function public.request_number_code()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_profile public.profiles;
    v_digits text;
    v_code text;
    v_recent int;
begin
    select * into v_profile from public.profiles where id = auth.uid();
    if v_profile.id is null then
        return jsonb_build_object('ok', false, 'reason', 'NOT_SIGNED_IN');
    end if;
    if v_profile.number_confirmed then
        return jsonb_build_object('ok', true, 'already', true);
    end if;

    select count(*) into v_recent
      from public.number_verifications
     where profile_id = v_profile.id
       and created_at > now() - interval '1 hour';
    if v_recent >= 5 then
        return jsonb_build_object('ok', false, 'reason', 'TOO_MANY');
    end if;

    v_digits := regexp_replace(coalesce(v_profile.phone, ''), '[^0-9]', '', 'g');

    update public.number_verifications
       set status = 'replaced'
     where profile_id = v_profile.id and status = 'pending';

    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');

    insert into public.number_verifications (profile_id, phone, code)
    values (v_profile.id, v_digits, v_code);

    return jsonb_build_object('ok', true, 'code', v_code, 'phone', v_digits);
end $$;

grant execute on function public.request_number_code() to authenticated;

-- Ops confirms by hand when the person has no WhatsApp at all. The record says
-- who did it, so a manual confirmation is visible rather than invisible.
create or replace function public.ops_confirm_number_by_call(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_role text;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then
        return jsonb_build_object('ok', false, 'reason', 'NOT_OPS');
    end if;

    update public.profiles
       set number_confirmed = true,
           number_proven_by = 'ops_call',
           number_confirmed_by = auth.uid(),
           number_confirmed_at = now()
     where id = p_profile_id;

    update public.number_verifications
       set status = 'confirmed', proven_by = 'ops_call',
           confirmed_by = auth.uid(), confirmed_at = now()
     where profile_id = p_profile_id and status = 'pending';

    return jsonb_build_object('ok', true);
end $$;

grant execute on function public.ops_confirm_number_by_call(uuid) to authenticated;

-- Called only by the Edge Function with the service role, after the signature
-- check. Matching is on the code in the message, not on the sender's number:
-- WhatsApp may send a business-scoped user id and no phone fields at all.
create or replace function public.confirm_number_from_whatsapp(
    p_code text,
    p_wa_user_id text default null,
    p_wamid text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_row public.number_verifications;
begin
    select * into v_row
      from public.number_verifications
     where code = p_code
       and status = 'pending'
       and expires_at > now()
     order by created_at desc
     limit 1;

    if v_row.id is null then
        return jsonb_build_object('ok', false, 'reason', 'NO_MATCH');
    end if;

    update public.number_verifications
       set status = 'confirmed', proven_by = 'whatsapp_code',
           wa_user_id = coalesce(p_wa_user_id, wa_user_id),
           wamid = coalesce(p_wamid, wamid),
           confirmed_at = now()
     where id = v_row.id;

    update public.profiles
       set number_confirmed = true,
           number_proven_by = 'whatsapp_code',
           number_confirmed_at = now()
     where id = v_row.profile_id;

    return jsonb_build_object('ok', true, 'profile_id', v_row.profile_id);
end $$;

revoke all on function public.confirm_number_from_whatsapp(text, text, text) from public;
revoke all on function public.confirm_number_from_whatsapp(text, text, text) from authenticated;
grant execute on function public.confirm_number_from_whatsapp(text, text, text) to service_role;

notify pgrst, 'reload schema';
