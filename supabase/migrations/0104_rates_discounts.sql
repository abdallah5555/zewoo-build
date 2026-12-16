-- النسب والخصومات: إعدادات المالك وأكواد الخصم.
-- كل حاجة بتتولد مقفولة وعلى صفر. الشاشة دي بتضبط أرقام بس،
-- ومفيش أي خصم أو تحصيل بيحصل من هنا. ربط الخصم الفعلي قرار منفصل.

alter table public.app_settings
    add column if not exists order_commission_enabled   boolean not null default false,
    add column if not exists order_commission_bps       integer not null default 0 check (order_commission_bps between 0 and 5000),
    add column if not exists captain_commission_enabled boolean not null default false,
    add column if not exists captain_commission_bps     integer not null default 0 check (captain_commission_bps between 0 and 5000),
    add column if not exists discount_on_delivery_only  boolean not null default true;

create table if not exists public.discount_codes (
    id          uuid primary key default gen_random_uuid(),
    code        text not null unique check (char_length(trim(code)) between 3 and 24),
    percent_bps integer not null check (percent_bps between 1 and 10000),
    max_uses    integer check (max_uses is null or max_uses > 0),
    uses        integer not null default 0,
    expires_at  date,
    is_active   boolean not null default true,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);

alter table public.discount_codes enable row level security;
-- مفيش سياسات: كل الوصول من الدوال تحت.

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
                       'expires_at', c.expires_at,
                       'is_active', c.is_active,
                       'created_at', c.created_at
                   ) order by c.created_at desc)
              from public.discount_codes c
        ), '[]'::jsonb)
    );
end;
$function$;

create or replace function public.ops_set_rates(
    p_order_enabled   boolean,
    p_order_bps       integer,
    p_captain_enabled boolean,
    p_captain_bps     integer
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role text;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;
    if p_order_bps is null or p_order_bps < 0 or p_order_bps > 5000 then raise exception 'BAD_RATE'; end if;
    if p_captain_bps is null or p_captain_bps < 0 or p_captain_bps > 5000 then raise exception 'BAD_RATE'; end if;

    update public.app_settings
       set order_commission_enabled = coalesce(p_order_enabled, false),
           order_commission_bps = p_order_bps,
           captain_commission_enabled = coalesce(p_captain_enabled, false),
           captain_commission_bps = p_captain_bps,
           updated_at = now()
     where id;

    return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.ops_save_discount_code(
    p_id         uuid,
    p_code       text,
    p_percent_bps integer,
    p_max_uses   integer,
    p_expires_at date,
    p_is_active  boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role text;
    v_code text := upper(trim(coalesce(p_code, '')));
    v_id   uuid;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;
    if char_length(v_code) < 3 or char_length(v_code) > 24 then raise exception 'BAD_CODE'; end if;
    if p_percent_bps is null or p_percent_bps < 1 or p_percent_bps > 10000 then raise exception 'BAD_PERCENT'; end if;
    if p_max_uses is not null and p_max_uses < 1 then raise exception 'BAD_MAX_USES'; end if;

    if p_id is null then
        insert into public.discount_codes (code, percent_bps, max_uses, expires_at, is_active)
        values (v_code, p_percent_bps, p_max_uses, p_expires_at, coalesce(p_is_active, true))
        returning id into v_id;
    else
        update public.discount_codes
           set code = v_code,
               percent_bps = p_percent_bps,
               max_uses = p_max_uses,
               expires_at = p_expires_at,
               is_active = coalesce(p_is_active, true),
               updated_at = now()
         where id = p_id
         returning id into v_id;
        if v_id is null then raise exception 'NOT_FOUND'; end if;
    end if;

    return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;

create or replace function public.ops_delete_discount_code(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role text;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;
    delete from public.discount_codes where id = p_id;
    return jsonb_build_object('ok', true);
end;
$function$;

grant execute on function public.ops_rates() to authenticated;
grant execute on function public.ops_set_rates(boolean, integer, boolean, integer) to authenticated;
grant execute on function public.ops_save_discount_code(uuid, text, integer, integer, date, boolean) to authenticated;
grant execute on function public.ops_delete_discount_code(uuid) to authenticated;
