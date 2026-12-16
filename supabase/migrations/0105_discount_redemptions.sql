-- كود الخصم بيتستخدم مرة واحدة لكل عميل، غير السقف الكلي.
-- الجدول ده بيسجل مين استخدم أنهي كود، والقيد الفريد هو اللي بيمنع التكرار.

create table if not exists public.discount_redemptions (
    id          uuid primary key default gen_random_uuid(),
    code_id     uuid not null references public.discount_codes(id) on delete cascade,
    customer_id uuid not null references public.profiles(id) on delete cascade,
    order_id    uuid,
    created_at  timestamptz not null default now(),
    unique (code_id, customer_id)
);

alter table public.discount_redemptions enable row level security;

-- الشاشة بتعرض كام عميل استخدم كل كود، جنب السقف الكلي.
create or replace function public.ops_rates()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role text;
    s      public.app_settings;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;

    select * into s from public.app_settings where id;
    return jsonb_build_object(
        'order_commission_enabled', coalesce(s.order_commission_enabled, false),
        'order_commission_bps', coalesce(s.order_commission_bps, 0),
        'captain_commission_enabled', coalesce(s.captain_commission_enabled, false),
        'captain_commission_bps', coalesce(s.captain_commission_bps, 0),
        'discount_on_delivery_only', coalesce(s.discount_on_delivery_only, true),
        'codes', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', c.id,
                       'code', c.code,
                       'percent_bps', c.percent_bps,
                       'max_uses', c.max_uses,
                       'uses', c.uses,
                       'customers', (select count(*) from public.discount_redemptions r where r.code_id = c.id),
                       'expires_at', c.expires_at,
                       'is_active', c.is_active,
                       'created_at', c.created_at
                   ) order by c.created_at desc)
              from public.discount_codes c
        ), '[]'::jsonb)
    );
end;
$function$;

-- بيتأكد إن الكود شغال ومش مستخدم قبل كده للعميل ده. مش بيسجل حاجة.
create or replace function public.discount_check_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid  uuid := auth.uid();
    c      public.discount_codes;
    v_code text := upper(trim(coalesce(p_code, '')));
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into c from public.discount_codes where code = v_code;
    if c.id is null then return jsonb_build_object('ok', false, 'reason', 'NOT_FOUND'); end if;
    if not c.is_active then return jsonb_build_object('ok', false, 'reason', 'OFF'); end if;
    if c.expires_at is not null and c.expires_at < current_date then
        return jsonb_build_object('ok', false, 'reason', 'EXPIRED');
    end if;
    if c.max_uses is not null and c.uses >= c.max_uses then
        return jsonb_build_object('ok', false, 'reason', 'USED_UP');
    end if;
    if exists (select 1 from public.discount_redemptions r where r.code_id = c.id and r.customer_id = v_uid) then
        return jsonb_build_object('ok', false, 'reason', 'ALREADY_USED');
    end if;

    return jsonb_build_object('ok', true, 'percent_bps', c.percent_bps, 'code', c.code);
end;
$function$;

-- بيسجل الاستخدام مرة واحدة لكل عميل. لسه مش متوصل بأي أوردر أو دفع.
create or replace function public.discount_redeem_code(p_code text, p_order_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid  uuid := auth.uid();
    check_res jsonb;
    c      public.discount_codes;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;

    check_res := public.discount_check_code(p_code);
    if not (check_res->>'ok')::boolean then
        return check_res;
    end if;

    select * into c from public.discount_codes where code = upper(trim(p_code));

    insert into public.discount_redemptions (code_id, customer_id, order_id)
    values (c.id, v_uid, p_order_id);

    update public.discount_codes set uses = uses + 1, updated_at = now() where id = c.id;

    return jsonb_build_object('ok', true, 'percent_bps', c.percent_bps);
end;
$function$;

grant execute on function public.discount_check_code(text) to authenticated;
grant execute on function public.discount_redeem_code(text, uuid) to authenticated;
