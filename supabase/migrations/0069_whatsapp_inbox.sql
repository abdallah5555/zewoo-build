-- WhatsApp inbox.
--
-- One row per conversation, keyed by the phone that wrote to us, and one row per
-- message in both directions. `handler` is the switch that stops the bot: while
-- it says 'human' the bot answers nothing in that conversation and a person does.
-- Nothing here touches orders, money, dispatch or fees; it only keeps what was
-- said and who is answering.

create table if not exists public.whatsapp_conversations (
    wa_phone             text primary key,
    display_name         text,
    profile_id           uuid references public.profiles(id) on delete set null,
    handler              text not null default 'bot' check (handler in ('bot', 'human')),
    state                text not null default 'open' check (state in ('open', 'done')),
    unread_count         integer not null default 0,
    last_message_at      timestamptz,
    last_message_preview text,
    last_direction       text check (last_direction in ('in', 'out')),
    created_at           timestamptz not null default now(),
    updated_at           timestamptz not null default now()
);

create index if not exists whatsapp_conversations_recent
    on public.whatsapp_conversations (last_message_at desc nulls last);

create table if not exists public.whatsapp_messages (
    id         uuid primary key default gen_random_uuid(),
    wa_phone   text not null references public.whatsapp_conversations(wa_phone) on delete cascade,
    direction  text not null check (direction in ('in', 'out')),
    author     text not null check (author in ('customer', 'bot', 'human')),
    body       text,
    kind       text not null default 'text',
    wamid      text,
    status     text check (status in ('accepted', 'sent', 'delivered', 'read', 'failed')),
    error      text,
    created_at timestamptz not null default now()
);

create index if not exists whatsapp_messages_thread
    on public.whatsapp_messages (wa_phone, created_at);
create unique index if not exists whatsapp_messages_wamid
    on public.whatsapp_messages (wamid) where wamid is not null;

alter table public.whatsapp_conversations enable row level security;
alter table public.whatsapp_messages enable row level security;
-- No policies on purpose: the app never reads these tables directly, it goes
-- through the ops_ functions below, and the bot writes with the service role.

-- ---------------------------------------------------------------- the bot writes

-- One call per message: keeps the conversation row in step and returns whether a
-- person owns the conversation, so the webhook knows to stay quiet.
drop function if exists public.wa_log_message(text, text, text, text, text, text, text);
create or replace function public.wa_log_message(
    p_phone text,
    p_direction text,
    p_author text,
    p_body text default null,
    p_kind text default 'text',
    p_wamid text default null,
    p_name text default null,
    p_error text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
    v_phone   text := public.normalize_phone(p_phone);
    v_preview text;
    v_handler text;
    v_profile uuid;
    v_id      uuid;
begin
    if v_phone is null then raise exception 'BAD_PHONE'; end if;
    if p_direction not in ('in', 'out') then raise exception 'BAD_DIRECTION'; end if;
    if p_author not in ('customer', 'bot', 'human') then raise exception 'BAD_AUTHOR'; end if;

    select profile_id into v_profile from public.whatsapp_sessions where wa_phone = v_phone;

    insert into public.whatsapp_conversations as c (wa_phone, display_name, profile_id, last_message_at)
    values (v_phone, nullif(btrim(coalesce(p_name, '')), ''), v_profile, now())
    on conflict (wa_phone) do update
        set display_name = coalesce(excluded.display_name, c.display_name),
            profile_id   = coalesce(excluded.profile_id, c.profile_id),
            updated_at   = now();

    v_preview := left(
        coalesce(
            nullif(btrim(coalesce(p_body, '')), ''),
            case p_kind when 'location' then '📍 موقع' when 'image' then '📷 صورة'
                        when 'audio' then '🎤 رسالة صوتية' when 'document' then '📎 ملف'
                        else '[رسالة]' end
        ),
        160
    );

    insert into public.whatsapp_messages (wa_phone, direction, author, body, kind, wamid, status, error)
    values (v_phone, p_direction, p_author, p_body, coalesce(p_kind, 'text'), p_wamid,
            case when p_error is not null then 'failed'
                 when p_direction = 'out' then 'accepted' end,
            left(nullif(btrim(coalesce(p_error, '')), ''), 400))
    on conflict (wamid) where wamid is not null do nothing
    returning id into v_id;

    -- Meta retries the same webhook for up to seven days. A repeat is already
    -- stored, so it must not count again as unread or move the conversation.
    if v_id is not null then
        update public.whatsapp_conversations c
           set last_message_at      = now(),
               last_message_preview = v_preview,
               last_direction       = p_direction,
               unread_count         = case when p_direction = 'in' then c.unread_count + 1 else c.unread_count end,
               handler              = case when p_author = 'human' then 'human' else c.handler end,
               state                = case when p_direction = 'in' and c.state = 'done' then 'open' else c.state end,
               updated_at           = now()
         where c.wa_phone = v_phone
        returning c.handler into v_handler;
    else
        select c.handler into v_handler from public.whatsapp_conversations c where c.wa_phone = v_phone;
    end if;

    return jsonb_build_object('id', v_id, 'handler', v_handler, 'duplicate', v_id is null);
end $fn$;

revoke all on function public.wa_log_message(text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.wa_log_message(text, text, text, text, text, text, text, text) to service_role;

-- Delivery receipts from Meta, in order: a late "sent" never overwrites "read".
create or replace function public.wa_set_message_status(p_wamid text, p_status text, p_error text default null)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
    v_rank_new integer;
    v_rows     integer;
begin
    if p_wamid is null or p_status is null then return false; end if;
    v_rank_new := case p_status when 'accepted' then 1 when 'sent' then 2 when 'delivered' then 3
                                when 'read' then 4 when 'failed' then 5 else 0 end;
    if v_rank_new = 0 then return false; end if;

    update public.whatsapp_messages m
       set status = p_status,
           error  = case when p_status = 'failed' then left(coalesce(p_error, ''), 400) else m.error end
     where m.wamid = p_wamid
       and coalesce(case m.status when 'accepted' then 1 when 'sent' then 2 when 'delivered' then 3
                                  when 'read' then 4 when 'failed' then 5 else 0 end, 0) <= v_rank_new;
    get diagnostics v_rows = row_count;
    return v_rows > 0;
end $fn$;

revoke all on function public.wa_set_message_status(text, text, text) from public, anon, authenticated;
grant execute on function public.wa_set_message_status(text, text, text) to service_role;

-- ---------------------------------------------------------------- the admin reads

create or replace function public.ops_wa_conversations(
    p_search text default null,
    p_filter text default null,
    p_limit integer default 200
) returns table (
    wa_phone text,
    name text,
    phone text,
    handler text,
    state text,
    unread_count integer,
    last_message_at timestamptz,
    last_message_preview text,
    last_direction text,
    messages_count integer,
    orders_count integer
)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
    v_digits text := regexp_replace(coalesce(p_search, ''), '[^0-9]', '', 'g');
begin
    perform public._ops_guard();
    return query
    select c.wa_phone,
           coalesce(nullif(btrim(pr.full_name), ''), c.display_name, c.wa_phone),
           coalesce(pr.phone, c.wa_phone),
           c.handler, c.state, c.unread_count,
           c.last_message_at, c.last_message_preview, c.last_direction,
           (select count(*)::int from public.whatsapp_messages m where m.wa_phone = c.wa_phone),
           (select count(*)::int from public.orders o where o.customer_id = pr.id)
      from public.whatsapp_conversations c
      left join public.profiles pr on pr.id = c.profile_id
     where (p_search is null or p_search = ''
            or c.wa_phone ilike '%' || p_search || '%'
            or coalesce(pr.full_name, '') ilike '%' || p_search || '%'
            or coalesce(pr.phone, '') ilike '%' || p_search || '%'
            or coalesce(c.display_name, '') ilike '%' || p_search || '%'
            or (v_digits <> '' and regexp_replace(c.wa_phone, '[^0-9]', '', 'g') like '%' || v_digits || '%'))
       and (p_filter is null or p_filter = '' or p_filter = 'all'
            or (p_filter = 'unread' and c.unread_count > 0)
            or (p_filter = 'human'  and c.handler = 'human')
            or (p_filter = 'bot'    and c.handler = 'bot')
            or (p_filter = 'open'   and c.state = 'open')
            or (p_filter = 'done'   and c.state = 'done'))
     order by c.last_message_at desc nulls last
     limit coalesce(p_limit, 200);
end $fn$;

-- Opening a conversation clears its unread count, which is what "read" means here.
create or replace function public.ops_wa_thread(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_out   jsonb;
begin
    perform public._ops_guard();
    if v_phone is null then raise exception 'BAD_PHONE'; end if;

    update public.whatsapp_conversations
       set unread_count = 0, updated_at = now()
     where wa_phone = v_phone;

    select jsonb_build_object(
        'conversation', (
            select to_jsonb(c) || jsonb_build_object(
                       'name', coalesce(nullif(btrim(pr.full_name), ''), c.display_name, c.wa_phone),
                       'phone', coalesce(pr.phone, c.wa_phone))
              from public.whatsapp_conversations c
              left join public.profiles pr on pr.id = c.profile_id
             where c.wa_phone = v_phone),
        'messages', coalesce((
            select jsonb_agg(to_jsonb(m) order by m.created_at, case m.direction when 'in' then 0 else 1 end)
              from (select * from public.whatsapp_messages
                     where wa_phone = v_phone
                     order by created_at desc
                     limit 300) m), '[]'::jsonb)
    ) into v_out;

    return v_out;
end $fn$;

create or replace function public.ops_wa_set_handler(p_phone text, p_handler text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_row   public.whatsapp_conversations;
begin
    perform public._ops_guard();
    if p_handler not in ('bot', 'human') then raise exception 'BAD_HANDLER'; end if;
    update public.whatsapp_conversations
       set handler = p_handler, updated_at = now()
     where wa_phone = v_phone
    returning * into v_row;
    if not found then raise exception 'CONVERSATION_NOT_FOUND'; end if;
    return to_jsonb(v_row);
end $fn$;

create or replace function public.ops_wa_set_state(p_phone text, p_state text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_row   public.whatsapp_conversations;
begin
    perform public._ops_guard();
    if p_state not in ('open', 'done') then raise exception 'BAD_STATE'; end if;
    update public.whatsapp_conversations
       set state = p_state, unread_count = case when p_state = 'done' then 0 else unread_count end,
           updated_at = now()
     where wa_phone = v_phone
    returning * into v_row;
    if not found then raise exception 'CONVERSATION_NOT_FOUND'; end if;
    return to_jsonb(v_row);
end $fn$;
