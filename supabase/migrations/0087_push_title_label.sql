-- 0087 إشعار الموبايل (Expo) برضه بيقول هو عن إيه: نفس لافتة الحالة في العنوان.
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
               'title', public._ops_tg_label(v_row.case_id),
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
