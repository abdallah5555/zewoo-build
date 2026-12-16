-- 0081 التحويل لبني آدم بيوصل إشعار على الموبايل، مش كارت على شاشة محدش فاتحها.
-- نفس مسار الإشعارات اللي الأوردرات بتستخدمه: Expo من خلال pg_net، والتوكنز من push_tokens.
-- الإشعار بيتضرب مرة واحدة وقت فتح التحويل بس. لو نفس العميل طلب تاني والتحويل لسه مفتوح،
-- الدالة wa_handoff بتحدّث نفس السطر مش بتضيف سطر جديد، فمفيش إشعار تاني.

create or replace function public._wa_handoff_notify(p_handoff_id bigint)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_row      public.wa_handoffs;
    v_ids      uuid[];
    v_messages jsonb;
    v_body     text;
begin
    select * into v_row from public.wa_handoffs where id = p_handoff_id;
    if v_row.id is null then return; end if;

    -- الإدارة هي اللي بتستقبل: كل حساب دور ops.
    select array_agg(p.id) into v_ids
      from public.profiles p
     where p.role::text = 'ops';
    if v_ids is null or array_length(v_ids, 1) is null then return; end if;

    -- الرقم واللي طلبه، مختصرين، عشان يتصرف من الإشعار نفسه.
    v_body := coalesce(v_row.wa_phone, 'رقم مش معروف');
    if coalesce(btrim(v_row.reason), '') <> '' then
        v_body := v_body || ' · ' || left(btrim(v_row.reason), 120);
    end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', 'حد عايز يتكلم مع حد',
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

    -- مفيش أجهزة متسجلة: مفيش إشعار، ومفيش خطأ. التحويل نفسه بيكمل عادي.
    if v_messages is null then return; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
exception
    when others then
        -- إشعار وقع مايوقفش تحويل ولا رد للعميل.
        null;
end $$;

revoke all on function public._wa_handoff_notify(bigint) from public;

create or replace function public._wa_handoffs_push()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    perform public._wa_handoff_notify(new.id);
    return null;
end $$;

revoke all on function public._wa_handoffs_push() from public;

drop trigger if exists wa_handoffs_push on public.wa_handoffs;
create trigger wa_handoffs_push
    after insert on public.wa_handoffs
    for each row execute function public._wa_handoffs_push();
