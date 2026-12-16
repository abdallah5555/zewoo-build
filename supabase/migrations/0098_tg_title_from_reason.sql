-- 0098 كلمة السبب في إشعار تليجرام هي نفس كلمة السبب في كارت شاشة الأوبس، من نفس المصدر.
--
-- 0086 و0087 كانوا بيستخدموا قايمة لافتات خاصة بالإشعارات (ops_tg_labels). اتشالت،
-- وبقى الاتنين بيقروا public.wa_handoff_reason(case_id) ->> 'label'.
-- لو الحالة ملها سطر، الدالة نفسها بترجع «حد طلب يكلم حد»، فمفيش قايمة احتياطية هنا.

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

    v_body := '<b>' || public._ops_tg_escape(public.wa_handoff_reason(v_case) ->> 'label') || '</b> · '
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

-- نفس الكلمة في إشعار الموبايل كمان.
create or replace function public._wa_handoff_notify(p_handoff_id bigint)
returns void language plpgsql security definer set search_path = public, net, pg_temp as $$
declare
    v_row      public.wa_handoffs;
    v_ids      uuid[];
    v_messages jsonb;
    v_body     text;
begin
    select * into v_row from public.wa_handoffs where id = p_handoff_id;
    if v_row.id is null then return; end if;

    select array_agg(p.id) into v_ids from public.profiles p where p.role::text = 'ops';
    if v_ids is null or array_length(v_ids, 1) is null then return; end if;

    v_body := coalesce(v_row.wa_phone, 'رقم مش معروف');
    if coalesce(btrim(v_row.reason), '') <> '' then
        v_body := v_body || ' · ' || left(btrim(v_row.reason), 120);
    end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', public.wa_handoff_reason(v_row.case_id) ->> 'label',
               'body', v_body,
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object(
                   'kind', 'wa_handoff',
                   'handoff_id', v_row.id,
                   'wa_phone', v_row.wa_phone,
                   'case_id', v_row.case_id)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = any(v_ids)
       and t.token like 'Expo%';

    if v_messages is null then return; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
exception
    when others then null;
end $$;
revoke all on function public._wa_handoff_notify(bigint) from public;

drop table if exists public.ops_tg_labels;
drop function if exists public._ops_tg_label(text);
