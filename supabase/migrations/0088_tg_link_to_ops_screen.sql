-- 0088 اللينك في إشعار تليجرام بيفتح المحادثة جوه شاشة الأوبس في التطبيق، مش واتساب.
-- الرقم بيفضل في نص الرسالة عشان يتصرف منه لو حب.
-- تليجرام بيقرا HTML، فالكلام بيتعمله escape عشان رسالة فيها < أو & ماتكسرش الرسالة.

create or replace function public._ops_tg_escape(p_text text)
returns text language sql immutable as $$
    select replace(replace(replace(coalesce(p_text, ''),
        '&', '&amp;'), '<', '&lt;'), '>', '&gt;');
$$;
revoke all on function public._ops_tg_escape(text) from anon, authenticated;

-- الرقم في اللينك أرقام بس: علامة + في اللينك بتتحول لمسافة في بعض التطبيقات،
-- والـ %2B بتتلخبط في غيرها. الدالة اللي بتقرا الرقم في التطبيق بتظبطه لوحدها.
create or replace function public._ops_tg_app_link(p_phone text)
returns text language sql immutable as $$
    select 'https://delivery-60l.pages.dev/admin/whatsapp/' || regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
$$;
revoke all on function public._ops_tg_app_link(text) from anon, authenticated;

create or replace function public._wa_handoff_telegram(p_handoff_id bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_row  public.wa_handoffs;
    v_body text;
begin
    select * into v_row from public.wa_handoffs where id = p_handoff_id;
    if v_row.id is null then return; end if;

    v_body := '<b>' || public._ops_tg_escape(public._ops_tg_label(v_row.case_id)) || '</b> · '
              || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
              || E'\n' || 'الرقم: ' || public._ops_tg_escape(coalesce(v_row.wa_phone, 'رقم مش معروف'));
    if coalesce(btrim(v_row.reason), '') <> '' then
        v_body := v_body || E'\n' || 'الطلب: ' || public._ops_tg_escape(left(btrim(v_row.reason), 300));
    end if;
    if coalesce(v_row.wa_phone, '') <> '' then
        v_body := v_body || E'\n'
                || '<a href="' || public._ops_tg_app_link(v_row.wa_phone) || '">افتح المحادثة في التطبيق</a>';
    end if;

    perform public._ops_tg_enqueue(v_body);
end $$;
revoke all on function public._wa_handoff_telegram(bigint) from anon, authenticated;

create or replace function public._wa_messages_tg()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_case   text;
    v_text   text;
    v_body   text;
begin
    if new.direction <> 'in' or new.author <> 'customer' then return null; end if;

    select case_id into v_case from public.wa_handoffs
     where wa_phone = new.wa_phone and status = 'open'
     order by id desc limit 1;
    if not found then return null; end if;

    v_text := coalesce(nullif(btrim(coalesce(new.body, '')), ''),
        case new.kind
            when 'location' then '📍 موقع'
            when 'image'    then '📷 صورة'
            when 'audio'    then '🎤 رسالة صوتية'
            when 'document' then '📎 ملف'
            else '[رسالة]'
        end);

    v_body := '<b>' || public._ops_tg_escape(public._ops_tg_label(v_case)) || '</b> · '
              || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
              || E'\n' || 'الرقم: ' || public._ops_tg_escape(coalesce(new.wa_phone, ''))
              || E'\n' || public._ops_tg_escape(left(v_text, 900));
    if coalesce(new.wa_phone, '') <> '' then
        v_body := v_body || E'\n'
                || '<a href="' || public._ops_tg_app_link(new.wa_phone) || '">افتح المحادثة في التطبيق</a>';
    end if;

    perform public._ops_tg_enqueue(v_body);
    return null;
end $$;
revoke all on function public._wa_messages_tg() from anon, authenticated;
