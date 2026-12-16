-- 0082 التحويل لبني آدم بيوصل على تليجرام كمان، عشان تليجرام شغال من غير ما حد ينزّل التطبيق.
-- الإشعار بيتضرب مرة واحدة وقت فتح التحويل. التحويل اللي لسه مفتوح ونفس العميل طلب تاني
-- مش بيفتح سطر جديد، فمفيش رسالة تانية.
-- مفيش شات مربوط: مفيش رسالة ومفيش خطأ، والتحويل بيكمل عادي.

-- الأرقام المسموح لها تربط شات: خط الطلبات ورقم عبدالله.
create table if not exists public.ops_telegram_numbers (
    phone      text primary key,
    label      text,
    created_at timestamptz not null default now()
);

insert into public.ops_telegram_numbers (phone, label)
values (public.normalize_phone('01501600192'), 'خط الطلبات'),
       (public.normalize_phone('01110663570'), 'عبدالله')
on conflict (phone) do nothing;

-- الشاتات المربوطة. الشات الواحد بيتسجل مرة واحدة، وأكتر من شات مسموح لنفس الرقم.
create table if not exists public.ops_telegram_chats (
    chat_id   bigint primary key,
    phone     text not null references public.ops_telegram_numbers(phone) on delete cascade,
    name      text,
    linked_at timestamptz not null default now()
);

-- سر الاتصال بين الداتابيز ودالة الإرسال. القيمة نفسها بتتحط من بره الميجريشن
-- (بتتولد عشوائي وبتتخزن كمان في أسرار الدوال باسم HANDOFF_HOOK_SECRET).
create table if not exists public.ops_notify_hooks (
    name   text primary key,
    secret text not null
);

alter table public.ops_telegram_numbers enable row level security;
alter table public.ops_telegram_chats   enable row level security;
alter table public.ops_notify_hooks     enable row level security;
revoke all on public.ops_telegram_numbers from anon, authenticated;
revoke all on public.ops_telegram_chats   from anon, authenticated;
revoke all on public.ops_notify_hooks     from anon, authenticated;

-- البوت بينادي الدالة دي لما حد يبعت رقمه. الرقم لازم يكون واحد من أرقام الإدارة،
-- وأي رقم تاني بيترفض ومش بيتربط.
create or replace function public.ops_telegram_link(
    p_chat_id bigint, p_phone text, p_name text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_label text;
begin
    if p_chat_id is null or v_phone is null then
        return jsonb_build_object('ok', false, 'reason', 'no_number');
    end if;

    select label into v_label from public.ops_telegram_numbers where phone = v_phone;
    if not found then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;

    insert into public.ops_telegram_chats (chat_id, phone, name)
    values (p_chat_id, v_phone, p_name)
    on conflict (chat_id) do update
        set phone = excluded.phone,
            name = coalesce(excluded.name, public.ops_telegram_chats.name),
            linked_at = now();

    return jsonb_build_object('ok', true, 'phone', v_phone, 'label', v_label);
end $$;

revoke all on function public.ops_telegram_link(bigint, text, text) from anon, authenticated;
grant execute on function public.ops_telegram_link(bigint, text, text) to service_role;

create or replace function public.ops_telegram_linked(p_chat_id bigint)
returns boolean language sql security definer set search_path = public, pg_temp as $$
    select exists (select 1 from public.ops_telegram_chats where chat_id = p_chat_id);
$$;
revoke all on function public.ops_telegram_linked(bigint) from anon, authenticated;
grant execute on function public.ops_telegram_linked(bigint) to service_role;

-- التحويل بيفتح: بننده دالة الإرسال اللي عندها توكن البوت.
create or replace function public._wa_handoff_telegram(p_handoff_id bigint)
returns void language plpgsql security definer set search_path = public, net, pg_temp as $$
declare
    v_exists boolean;
    v_secret text;
begin
    perform 1 from public.wa_handoffs where id = p_handoff_id;
    if not found then return; end if;

    -- مفيش شات مربوط: مفيش رسالة، ومفيش خطأ.
    select exists (select 1 from public.ops_telegram_chats) into v_exists;
    if not coalesce(v_exists, false) then return; end if;

    select secret into v_secret from public.ops_notify_hooks where name = 'handoff';
    if coalesce(v_secret, '') = '' then return; end if;

    perform net.http_post(
        url := 'https://jgodjcugfzwrxhunvwof.supabase.co/functions/v1/handoff-telegram',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-handoff-hook', v_secret),
        body := jsonb_build_object('handoff_id', p_handoff_id),
        timeout_milliseconds := 5000
    );
exception
    when others then
        -- إشعار وقع مايوقفش تحويل ولا رد للعميل.
        null;
end $$;

revoke all on function public._wa_handoff_telegram(bigint) from anon, authenticated;

create or replace function public._wa_handoffs_telegram()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    perform public._wa_handoff_telegram(new.id);
    return null;
end $$;

revoke all on function public._wa_handoffs_telegram() from anon, authenticated;

drop trigger if exists wa_handoffs_telegram on public.wa_handoffs;
create trigger wa_handoffs_telegram
    after insert on public.wa_handoffs
    for each row execute function public._wa_handoffs_telegram();
