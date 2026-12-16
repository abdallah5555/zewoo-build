-- 0084 إشعار تليجرام مع كل رسالة من العميل، بالترتيب، من غير ما تضيع رسالة.
--
-- التحويل بيفتح مرة واحدة زي ما هو. اللي بيتغير: كل رسالة جديدة من العميل وهو في تحويل مفتوح
-- بتتحط في طابور واحد (ops_tg_outbox) وبتتبعت لوحدها. الطابور هو اللي بيحفظ الترتيب:
-- الرقم اللي بيحدد الرسايل (id) بيزيد مع كل رسالة، ودالة الإرسال بتمشي عليه بالترتيب،
-- وواحدة بس بتشتغل على الشات في نفس الوقت (ops_tg_drain)، فمفيش رسالتين بيتقدموا على بعض.
--
-- أول رسالة في التحويل مش بتتبعت مرتين: وقت ما بتتسجل، التحويل لسه مفتوحش، فمفيش إشعار منها.
-- التحويل نفسه هو اللي بيبعت إشعار «حد طلب يكلم حد» وفيه نص رسالة العميل.
--
-- مفيش شات مربوط: الطابور بيفضل فاضي ومفيش أي نداء. التحويل بيكمل عادي.

create table if not exists public.ops_tg_outbox (
    id                  bigserial primary key,
    chat_id             bigint not null,
    body                text not null,
    created_at          timestamptz not null default now(),
    claimed_at          timestamptz,
    sent_at             timestamptz,
    telegram_message_id bigint,
    error               text
);

create index if not exists ops_tg_outbox_open
    on public.ops_tg_outbox (chat_id, id) where sent_at is null;

-- قفل بسيط: شات واحد بيتشتغل عليه واحد بس في المرة. لو الدالة وقعت، القفل بيقع لوحده بعد ٩٠ ثانية.
create table if not exists public.ops_tg_drain (
    chat_id    bigint primary key,
    started_at timestamptz not null default now()
);

alter table public.ops_tg_outbox enable row level security;
alter table public.ops_tg_drain  enable row level security;
revoke all on public.ops_tg_outbox from anon, authenticated;
revoke all on public.ops_tg_drain  from anon, authenticated;

-- بنداء الدالة اللي عندها توكن البوت، ومش بنستنى الرد.
create or replace function public._ops_tg_kick()
returns void language plpgsql security definer set search_path = public, net, pg_temp as $$
declare
    v_secret text;
begin
    select secret into v_secret from public.ops_notify_hooks where name = 'handoff';
    if coalesce(v_secret, '') = '' then return; end if;

    perform net.http_post(
        url := 'https://jgodjcugfzwrxhunvwof.supabase.co/functions/v1/handoff-telegram',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-handoff-hook', v_secret),
        body := jsonb_build_object('drain', true),
        timeout_milliseconds := 5000
    );
exception
    when others then null;
end $$;
revoke all on function public._ops_tg_kick() from anon, authenticated;

-- رسالة واحدة على كل شات مربوط، في نفس اللحظة، وبترتيب واحد.
create or replace function public._ops_tg_enqueue(p_body text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_chats bigint[];
begin
    if coalesce(btrim(p_body), '') = '' then return; end if;

    select array_agg(chat_id) into v_chats from public.ops_telegram_chats;
    if v_chats is null or array_length(v_chats, 1) is null then return; end if;

    insert into public.ops_tg_outbox (chat_id, body)
    select unnest(v_chats), p_body;

    perform public._ops_tg_kick();
end $$;
revoke all on function public._ops_tg_enqueue(text) from anon, authenticated;

-- التحويل فتح: إشعار واحد فيه الرقم واللي طلبه.
create or replace function public._wa_handoff_telegram(p_handoff_id bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_row    public.wa_handoffs;
    v_digits text;
    v_body   text;
begin
    select * into v_row from public.wa_handoffs where id = p_handoff_id;
    if v_row.id is null then return; end if;

    v_digits := regexp_replace(coalesce(v_row.wa_phone, ''), '[^0-9]', '', 'g');
    v_body := '🆕 حد طلب يكلم حد · ' || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
              || E'\n' || 'الرقم: ' || coalesce(v_row.wa_phone, 'رقم مش معروف');
    if coalesce(btrim(v_row.reason), '') <> '' then
        v_body := v_body || E'\n' || 'الطلب: ' || left(btrim(v_row.reason), 300);
    end if;
    if v_digits <> '' then
        v_body := v_body || E'\n' || 'افتح المحادثة: https://wa.me/' || v_digits;
    end if;

    perform public._ops_tg_enqueue(v_body);
end $$;
revoke all on function public._wa_handoff_telegram(bigint) from anon, authenticated;

-- كل رسالة جديدة من العميل وهو في تحويل مفتوح: إشعار لوحده.
create or replace function public._wa_messages_tg()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_text   text;
    v_digits text;
    v_body   text;
begin
    if new.direction <> 'in' or new.author <> 'customer' then return null; end if;

    perform 1 from public.wa_handoffs
     where wa_phone = new.wa_phone and status = 'open' limit 1;
    if not found then return null; end if;

    v_text := coalesce(nullif(btrim(coalesce(new.body, '')), ''),
        case new.kind
            when 'location' then '📍 موقع'
            when 'image'    then '📷 صورة'
            when 'audio'    then '🎤 رسالة صوتية'
            when 'document' then '📎 ملف'
            else '[رسالة]'
        end);
    v_digits := regexp_replace(coalesce(new.wa_phone, ''), '[^0-9]', '', 'g');

    v_body := '💬 ' || coalesce(new.wa_phone, '') || ' · '
              || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
              || E'\n' || left(v_text, 900);

    perform public._ops_tg_enqueue(v_body);
    return null;
end $$;
revoke all on function public._wa_messages_tg() from anon, authenticated;

drop trigger if exists wa_messages_tg on public.whatsapp_messages;
create trigger wa_messages_tg
    after insert on public.whatsapp_messages
    for each row execute function public._wa_messages_tg();

-- ------------------------------------------------------- الطابور: واحد بيصرف بالترتيب

create or replace function public.ops_tg_start_drain(p_chat_id bigint)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_ok boolean;
begin
    insert into public.ops_tg_drain (chat_id, started_at) values (p_chat_id, now())
    on conflict (chat_id) do update set started_at = now()
        where public.ops_tg_drain.started_at < now() - interval '90 seconds'
    returning true into v_ok;
    return coalesce(v_ok, false);
end $$;

create or replace function public.ops_tg_claim(p_chat_id bigint)
returns table (id bigint, body text)
language sql security definer set search_path = public, pg_temp as $$
    update public.ops_tg_outbox o
       set claimed_at = now()
     where o.id = (
        select x.id from public.ops_tg_outbox x
         where x.chat_id = p_chat_id
           and x.sent_at is null
           and (x.claimed_at is null or x.claimed_at < now() - interval '2 minutes')
         order by x.id
         limit 1
         for update skip locked)
    returning o.id, o.body;
$$;

create or replace function public.ops_tg_mark(
    p_id bigint, p_telegram_id bigint default null, p_error text default null
) returns void language sql security definer set search_path = public, pg_temp as $$
    update public.ops_tg_outbox
       set sent_at = now(),
           telegram_message_id = p_telegram_id,
           error = left(p_error, 300)
     where id = p_id;
$$;

create or replace function public.ops_tg_end_drain(p_chat_id bigint)
returns void language sql security definer set search_path = public, pg_temp as $$
    delete from public.ops_tg_drain where chat_id = p_chat_id;
$$;

create or replace function public.ops_tg_pending(p_chat_id bigint)
returns integer language sql security definer set search_path = public, pg_temp as $$
    select count(*)::int from public.ops_tg_outbox where chat_id = p_chat_id and sent_at is null;
$$;

revoke all on function public.ops_tg_start_drain(bigint) from anon, authenticated;
revoke all on function public.ops_tg_claim(bigint) from anon, authenticated;
revoke all on function public.ops_tg_mark(bigint, bigint, text) from anon, authenticated;
revoke all on function public.ops_tg_end_drain(bigint) from anon, authenticated;
revoke all on function public.ops_tg_pending(bigint) from anon, authenticated;
grant execute on function public.ops_tg_start_drain(bigint) to service_role;
grant execute on function public.ops_tg_claim(bigint) to service_role;
grant execute on function public.ops_tg_mark(bigint, bigint, text) to service_role;
grant execute on function public.ops_tg_end_drain(bigint) to service_role;
grant execute on function public.ops_tg_pending(bigint) to service_role;
