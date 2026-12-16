-- اشتراك المحلات: إعدادات السعر والمدة، وحالة اشتراك كل محل.
-- مقفول وعلى صفر. المحل مش مشترك بيفضل شغال عادي، الاشتراك بيتسجل ويبان بس.

alter table public.app_settings
    add column if not exists shop_subscription_enabled    boolean not null default false,
    add column if not exists shop_subscription_price_cents integer not null default 0 check (shop_subscription_price_cents >= 0),
    add column if not exists shop_subscription_period_days integer not null default 30 check (shop_subscription_period_days between 1 and 366);

create table if not exists public.shop_subscriptions (
    shop_id    uuid primary key references public.shops(id) on delete cascade,
    started_at date not null default current_date,
    expires_at date not null,
    is_active  boolean not null default true,
    note       text,
    updated_at timestamptz not null default now()
);

alter table public.shop_subscriptions enable row level security;

create or replace function public.ops_shop_subscriptions()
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
        'enabled', coalesce(s.shop_subscription_enabled, false),
        'price_cents', coalesce(s.shop_subscription_price_cents, 0),
        'period_days', coalesce(s.shop_subscription_period_days, 30),
        'shops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'shop_id', sh.id,
                       'name', sh.name,
                       'is_open', sh.is_open,
                       'subscribed', (sub.shop_id is not null and sub.is_active and sub.expires_at >= current_date),
                       'expires_at', sub.expires_at,
                       'started_at', sub.started_at,
                       'is_active', coalesce(sub.is_active, false),
                       'days_left', case when sub.expires_at is null then null else (sub.expires_at - current_date) end
                   ) order by sh.name)
              from public.shops sh
              left join public.shop_subscriptions sub on sub.shop_id = sh.id
        ), '[]'::jsonb)
    );
end;
$function$;

create or replace function public.ops_set_subscription_settings(
    p_enabled boolean,
    p_price_cents integer,
    p_period_days integer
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
    if p_price_cents is null or p_price_cents < 0 then raise exception 'BAD_PRICE'; end if;
    if p_period_days is null or p_period_days < 1 or p_period_days > 366 then raise exception 'BAD_PERIOD'; end if;

    update public.app_settings
       set shop_subscription_enabled = coalesce(p_enabled, false),
           shop_subscription_price_cents = p_price_cents,
           shop_subscription_period_days = p_period_days,
           updated_at = now()
     where id;

    return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.ops_set_shop_subscription(
    p_shop_id uuid,
    p_expires_at date,
    p_is_active boolean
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
    if p_expires_at is null then raise exception 'BAD_DATE'; end if;

    insert into public.shop_subscriptions (shop_id, started_at, expires_at, is_active, updated_at)
    values (p_shop_id, current_date, p_expires_at, coalesce(p_is_active, true), now())
    on conflict (shop_id) do update
        set expires_at = excluded.expires_at,
            is_active = excluded.is_active,
            updated_at = now();

    return jsonb_build_object('ok', true);
end;
$function$;

grant execute on function public.ops_shop_subscriptions() to authenticated;
grant execute on function public.ops_set_subscription_settings(boolean, integer, integer) to authenticated;
grant execute on function public.ops_set_shop_subscription(uuid, date, boolean) to authenticated;
