-- قائد الأسطول: دور خامس في التطبيق.
--
-- الفكرة: واحد عنده منادييب (موتوسيكلات) بيدخلهم التطبيق، وبياخد منهم نسبة.
-- كل حاجة هنا قراءة وحساب بس: مفيش أي صف بيتكتب في الدفتر، ومفيش أي مبلغ
-- بيتخصم من حد. النسبة بتتحسب من اللي المندوب كسبه فعلاً على الأوردرات اللي
-- اتسلّمت، وبتتعرض للطرفين. الخصم الفعلي قرار لوحده لما يتقرر.
--
-- نسبة المنصة موجودة في نفس جدول الإعدادات وقيمتها صفر دلوقتي، عشان تشغيلها
-- بعدين يبقى رقم بيتغير مش كود بيتكتب.

-- 1) الدور الجديد
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
    add constraint profiles_role_check
    check (role = any (array['customer'::text, 'shop'::text, 'courier'::text, 'ops'::text, 'captain'::text]));

-- 2) الأسطول: صف واحد لكل قائد
create table if not exists public.fleets (
    id            uuid primary key default gen_random_uuid(),
    captain_id    uuid not null unique references public.profiles (id) on delete cascade,
    name          text,
    commission_bps integer not null default 0 check (commission_bps between 0 and 5000),
    is_active     boolean not null default true,
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now()
);

-- 3) المنادييب اللي في الأسطول. المندوب في أسطول واحد بس، والتاريخ محفوظ.
create table if not exists public.fleet_members (
    id         uuid primary key default gen_random_uuid(),
    fleet_id   uuid not null references public.fleets (id) on delete cascade,
    courier_id uuid not null unique references public.profiles (id) on delete cascade,
    is_active  boolean not null default true,
    joined_at  timestamptz not null default now(),
    left_at    timestamptz
);

create index if not exists fleet_members_fleet_idx on public.fleet_members (fleet_id) where is_active;

-- 4) إعدادات المنصة: صف واحد. النسبة صفر، والفترة المجانية متسجلة كأرقام.
create table if not exists public.app_settings (
    id                     boolean primary key default true check (id),
    platform_commission_bps integer not null default 0 check (platform_commission_bps between 0 and 5000),
    free_orders_limit      integer not null default 500,
    free_months            integer not null default 3,
    updated_at             timestamptz not null default now()
);

insert into public.app_settings (id) values (true) on conflict (id) do nothing;

alter table public.fleets enable row level security;
alter table public.fleet_members enable row level security;
alter table public.app_settings enable row level security;

-- مفيش سياسات: كل الوصول من الدوال تحت، وكلها security definer.

-- 5) أسطول القائد اللي داخل. بيعمله لو مش موجود.
create or replace function public.fleet_me()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid   uuid := auth.uid();
    v_fleet public.fleets;
    v_rate  integer;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into v_fleet from public.fleets where captain_id = v_uid;
    if not found then
        insert into public.fleets (captain_id, name)
        values (v_uid, (select full_name from public.profiles where id = v_uid))
        returning * into v_fleet;
    end if;

    select platform_commission_bps into v_rate from public.app_settings where id;

    return jsonb_build_object(
        'fleet', to_jsonb(v_fleet),
        'platform_commission_bps', coalesce(v_rate, 0),
        'drivers_count', (select count(*) from public.fleet_members where fleet_id = v_fleet.id and is_active),
        'orders_count', (
            select count(*)
            from public.orders o
            join public.fleet_members m on m.courier_id = o.courier_id and m.fleet_id = v_fleet.id and m.is_active
            where o.status = 'delivered'
        )
    );
end;
$function$;

-- 6) القائد بيحدد نسبته بنفسه.
create or replace function public.fleet_set_rate(p_bps integer)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid uuid := auth.uid();
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;
    if p_bps is null or p_bps < 0 or p_bps > 5000 then raise exception 'RATE_OUT_OF_RANGE'; end if;

    update public.fleets set commission_bps = p_bps, updated_at = now() where captain_id = v_uid;
    if not found then raise exception 'NO_FLEET'; end if;

    return jsonb_build_object('ok', true, 'commission_bps', p_bps);
end;
$function$;

-- 7) ضم مندوب بالرقم. لازم يكون حسابه مندوب، وميكونش في أسطول تاني.
create or replace function public.fleet_add_driver(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid     uuid := auth.uid();
    v_fleet   public.fleets;
    v_profile public.profiles;
    v_phone   text := public.normalize_phone(p_phone);
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into v_fleet from public.fleets where captain_id = v_uid;
    if not found then raise exception 'NO_FLEET'; end if;

    if v_phone is null then raise exception 'PHONE_INVALID'; end if;

    select * into v_profile from public.profiles where public.normalize_phone(phone) = v_phone limit 1;
    if not found then raise exception 'NO_SUCH_ACCOUNT'; end if;
    if v_profile.role <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    if v_profile.id = v_uid then raise exception 'CANNOT_ADD_SELF'; end if;

    if exists (select 1 from public.fleet_members where courier_id = v_profile.id and is_active) then
        raise exception 'ALREADY_IN_FLEET';
    end if;

    insert into public.fleet_members (fleet_id, courier_id) values (v_fleet.id, v_profile.id);
    return jsonb_build_object('ok', true, 'courier_id', v_profile.id);
end;
$function$;

-- 8) شيل مندوب من الأسطول (بيتسجل إنه مشي، مش بيتمسح).
create or replace function public.fleet_remove_driver(p_courier_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid   uuid := auth.uid();
    v_fleet public.fleets;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;
    select * into v_fleet from public.fleets where captain_id = v_uid;
    if not found then raise exception 'NO_FLEET'; end if;

    update public.fleet_members
       set is_active = false, left_at = now()
     where fleet_id = v_fleet.id and courier_id = p_courier_id and is_active;
    if not found then raise exception 'NOT_IN_FLEET'; end if;

    return jsonb_build_object('ok', true);
end;
$function$;

-- 9) أرباح المندوب على أوردر: من الدفتر، من غير أي كتابة.
create or replace function public.fleet_order_earning(p_order_id uuid)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(l.amount_cents), 0)::integer
      from public.cash_ledger l
     where l.order_id = p_order_id
       and l.kind = 'courier_delivery_earning';
$function$;

-- 10) كشف القائد: لكل مندوب ولكل يوم. كله محسوب، مفيش صف بيتكتب.
create or replace function public.fleet_statement(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid     uuid := auth.uid();
    v_fleet   public.fleets;
    v_plat    integer;
    v_drivers jsonb;
    v_days    jsonb;
    v_tot     jsonb;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;
    select * into v_fleet from public.fleets where captain_id = v_uid;
    if not found then raise exception 'NO_FLEET'; end if;
    select platform_commission_bps into v_plat from public.app_settings where id;

    with rows as (
        select m.courier_id,
               p.full_name,
               p.phone,
               o.id as order_id,
               o.created_at,
               public.fleet_order_earning(o.id) as earning
          from public.fleet_members m
          join public.profiles p on p.id = m.courier_id
          join public.orders o on o.courier_id = m.courier_id
         where m.fleet_id = v_fleet.id
           and m.is_active
           and o.status = 'delivered'
           and o.created_at >= p_from
           and o.created_at < p_to
    )
    select jsonb_agg(jsonb_build_object(
               'courier_id', courier_id,
               'full_name', full_name,
               'phone', phone,
               'orders', orders,
               'gross_cents', gross,
               'captain_cut_cents', (gross * v_fleet.commission_bps) / 10000,
               'platform_cut_cents', (gross * coalesce(v_plat, 0)) / 10000,
               'driver_net_cents', gross
                   - (gross * v_fleet.commission_bps) / 10000
                   - (gross * coalesce(v_plat, 0)) / 10000
           ) order by gross desc)
      into v_drivers
      from (
        select courier_id, max(full_name) as full_name, max(phone) as phone,
               count(*) as orders, sum(earning) as gross
          from rows
         group by courier_id
      ) t;

    with rows as (
        select o.created_at, public.fleet_order_earning(o.id) as earning
          from public.fleet_members m
          join public.orders o on o.courier_id = m.courier_id
         where m.fleet_id = v_fleet.id
           and m.is_active
           and o.status = 'delivered'
           and o.created_at >= p_from
           and o.created_at < p_to
    )
    select jsonb_agg(jsonb_build_object(
               'day', day,
               'orders', orders,
               'gross_cents', gross,
               'captain_cut_cents', (gross * v_fleet.commission_bps) / 10000
           ) order by day)
      into v_days
      from (
        select date_trunc('day', created_at)::date as day, count(*) as orders, sum(earning) as gross
          from rows group by 1
      ) t;

    select jsonb_build_object(
               'orders', coalesce(sum(earning), 0),
               'count', count(*)
           )
      into v_tot
      from (
        select public.fleet_order_earning(o.id) as earning
          from public.fleet_members m
          join public.orders o on o.courier_id = m.courier_id
         where m.fleet_id = v_fleet.id and m.is_active and o.status = 'delivered'
           and o.created_at >= p_from and o.created_at < p_to
      ) t;

    return jsonb_build_object(
        'fleet', to_jsonb(v_fleet),
        'platform_commission_bps', coalesce(v_plat, 0),
        'from', p_from,
        'to', p_to,
        'drivers', coalesce(v_drivers, '[]'::jsonb),
        'days', coalesce(v_days, '[]'::jsonb),
        'totals', jsonb_build_object(
            'orders', coalesce((v_tot ->> 'count')::integer, 0),
            'gross_cents', coalesce((v_tot ->> 'orders')::integer, 0),
            'captain_cut_cents', (coalesce((v_tot ->> 'orders')::integer, 0) * v_fleet.commission_bps) / 10000,
            'platform_cut_cents', (coalesce((v_tot ->> 'orders')::integer, 0) * coalesce(v_plat, 0)) / 10000
        )
    );
end;
$function$;

-- 11) مندوب: يشوف أسطوله، ونسبته، وصافي اللي بيقبضه.
create or replace function public.my_fleet()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid   uuid := auth.uid();
    v_mem   public.fleet_members;
    v_fleet public.fleets;
    v_cap   public.profiles;
    v_plat  integer;
    v_gross integer;
    v_orders integer;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into v_mem from public.fleet_members where courier_id = v_uid and is_active;
    if not found then return jsonb_build_object('in_fleet', false); end if;

    select * into v_fleet from public.fleets where id = v_mem.fleet_id;
    select * into v_cap from public.profiles where id = v_fleet.captain_id;
    select platform_commission_bps into v_plat from public.app_settings where id;

    select coalesce(sum(public.fleet_order_earning(o.id)), 0), count(*)
      into v_gross, v_orders
      from public.orders o
     where o.courier_id = v_uid
       and o.status = 'delivered'
       and o.created_at >= date_trunc('month', now());

    return jsonb_build_object(
        'in_fleet', true,
        'fleet_name', v_fleet.name,
        'captain_name', v_cap.full_name,
        'commission_bps', v_fleet.commission_bps,
        'platform_commission_bps', coalesce(v_plat, 0),
        'month_orders', v_orders,
        'month_gross_cents', v_gross,
        'month_captain_cut_cents', (v_gross * v_fleet.commission_bps) / 10000,
        'month_platform_cut_cents', (v_gross * coalesce(v_plat, 0)) / 10000,
        'month_net_cents', v_gross
            - (v_gross * v_fleet.commission_bps) / 10000
            - (v_gross * coalesce(v_plat, 0)) / 10000
    );
end;
$function$;

-- 12) الأوبس: قائمة الأساطيل وأرقامها.
create or replace function public.ops_fleets()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role text;
    v_plat integer;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;

    select platform_commission_bps into v_plat from public.app_settings where id;

    return jsonb_build_object(
        'platform_commission_bps', coalesce(v_plat, 0),
        'fleets', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', f.id,
                       'name', f.name,
                       'captain_name', p.full_name,
                       'captain_phone', p.phone,
                       'commission_bps', f.commission_bps,
                       'is_active', f.is_active,
                       'drivers', (select count(*) from public.fleet_members m where m.fleet_id = f.id and m.is_active),
                       'delivered_orders', (
                           select count(*) from public.orders o
                             join public.fleet_members m on m.courier_id = o.courier_id and m.fleet_id = f.id and m.is_active
                            where o.status = 'delivered'
                       ),
                       'created_at', f.created_at
                   ) order by f.created_at)
              from public.fleets f
              join public.profiles p on p.id = f.captain_id
        ), '[]'::jsonb)
    );
end;
$function$;

grant execute on function public.fleet_me() to authenticated;
grant execute on function public.fleet_set_rate(integer) to authenticated;
grant execute on function public.fleet_add_driver(text) to authenticated;
grant execute on function public.fleet_remove_driver(uuid) to authenticated;
grant execute on function public.fleet_statement(timestamptz, timestamptz) to authenticated;
grant execute on function public.my_fleet() to authenticated;
grant execute on function public.ops_fleets() to authenticated;
