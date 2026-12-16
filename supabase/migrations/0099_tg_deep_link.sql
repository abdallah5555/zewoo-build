-- 0099 اللينك بيفتح التطبيق نفسه لو متسطّب، والمتصفح بديل لو مش متسطّب.
--
-- التطبيق عنده scheme اسمه delivery (app.json) ومفيش عنده universal links،
-- فمفيش لينك واحد يقدر يعمل الاتنين لوحده من غير صفحة وسطى مستضافة.
-- عشان كده الرسالة فيها لينكين واضحين: «افتح في التطبيق» (delivery:///admin/whatsapp/<رقم>)
-- و«أو في المتصفح» (شاشة الأوبس على الويب).

create or replace function public._ops_tg_deep_link(p_phone text)
returns text language sql immutable as $$
    select 'delivery:///admin/whatsapp/' || regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
$$;
revoke all on function public._ops_tg_deep_link(text) from anon, authenticated;

create or replace function public._wa_handoff_telegram(p_handoff_id bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_row  public.wa_handoffs;
    v_body text;
begin
    select * into v_row from public.wa_handoffs where id = p_handoff_id;
    if v_row.id is null then return; end if;

    v_body := '<b>' || public._ops_tg_escape(public.wa_handoff_reason(v_row.case_id) ->> 'label') || '</b> · '
              || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
              || E'\n' || 'الرقم: ' || public._ops_tg_escape(coalesce(v_row.wa_phone, 'رقم مش معروف'));
    if coalesce(btrim(v_row.reason), '') <> '' then
        v_body := v_body || E'\n' || 'الطلب: ' || public._ops_tg_escape(left(btrim(v_row.reason), 300));
    end if;
    if coalesce(v_row.wa_phone, '') <> '' then
        v_body := v_body || E'\n'
                || '<a href="' || public._ops_tg_deep_link(v_row.wa_phone) || '">افتح في التطبيق</a>'
                || ' · '
                || '<a href="' || public._ops_tg_app_link(v_row.wa_phone) || '">أو في المتصفح</a>';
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

    v_body := '<b>' || public._ops_tg_escape(public.wa_handoff_reason(v_case) ->> 'label') || '</b> · '
              || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
              || E'\n' || 'الرقم: ' || public._ops_tg_escape(coalesce(new.wa_phone, ''))
              || E'\n' || public._ops_tg_escape(left(v_text, 900));
    if coalesce(new.wa_phone, '') <> '' then
        v_body := v_body || E'\n'
                || '<a href="' || public._ops_tg_deep_link(new.wa_phone) || '">افتح في التطبيق</a>'
                || ' · '
                || '<a href="' || public._ops_tg_app_link(new.wa_phone) || '">أو في المتصفح</a>';
    end if;

    perform public._ops_tg_enqueue(v_body);
    return null;
end $$;
revoke all on function public._wa_messages_tg() from anon, authenticated;
