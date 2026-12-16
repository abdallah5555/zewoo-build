-- 0067 — throwaway: record what the WhatsApp send call actually returns.
--
-- The bot creates a session for an inbound message but the customer gets no reply,
-- and the function's own logs are not reachable, so the send result has to land
-- somewhere we can read. This table holds one row per send attempt: the phone
-- number id the function used, the length and first six characters of the token
-- it resolved (never the token itself), the HTTP status and the response body.
--
-- Temporary by design. Drop it once the send path is understood.

create table if not exists public.wa_debug (
    id bigserial primary key,
    ts timestamp with time zone not null default now(),
    to_phone text,
    phone_number_id text,
    token_len integer,
    token_prefix text,
    status integer,
    ok boolean,
    body text
);

alter table public.wa_debug enable row level security;
revoke all on public.wa_debug from public;
revoke all on public.wa_debug from anon;
revoke all on public.wa_debug from authenticated;
grant all on public.wa_debug to service_role;
grant usage, select on sequence public.wa_debug_id_seq to service_role;
