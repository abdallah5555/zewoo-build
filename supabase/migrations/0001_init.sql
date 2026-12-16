-- ============================================================
-- دليفري — الترحيل الأول (0001_init)
-- الجداول الستاشر، الصلاحيات، دالة تغيير الحالة، وصف الزون.
-- بيتلزق في Supabase SQL Editor مرة واحدة. آمن لو اتلزق تاني.
-- كل الأسعار أرقام صحيحة بالقروش (١ جنيه = ١٠٠ قرش).
-- محتاج بوستجريس ١٣ أو أحدث (gen_random_uuid مدمج، مش محتاج إضافة).
-- ============================================================

-- ---------- ١. الزون وقاعدة السعر ----------
create table if not exists public.zones (
    id                       uuid primary key default gen_random_uuid(),
    name                     text not null,
    center_lat               double precision not null,
    center_lng               double precision not null,
    radius_m                 integer not null check (radius_m > 0),
    base_fee_cents           integer not null check (base_fee_cents >= 0),
    per_km_cents             integer not null check (per_km_cents >= 0),
    min_fee_cents            integer not null default 0 check (min_fee_cents >= 0),
    road_factor              numeric(4,2) not null default 1.30 check (road_factor >= 1),
    max_route_km             numeric(6,2) not null default 12 check (max_route_km > 0),
    max_shops_per_order      integer not null default 3 check (max_shops_per_order between 1 and 10),
    max_cash_basket_cents    integer not null default 80000 check (max_cash_basket_cents > 0),
    courier_cash_limit_cents integer not null default 100000 check (courier_cash_limit_cents > 0),
    is_active                boolean not null default true,
    created_at               timestamptz not null default now(),
    updated_at               timestamptz not null default now()
);

-- ---------- ٢. البروفايلات ----------
create table if not exists public.profiles (
    id         uuid primary key references auth.users(id) on delete cascade,
    role       text not null check (role in ('customer','shop','courier','ops')),
    full_name  text,
    phone      text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists profiles_phone_idx on public.profiles (phone);

-- ---------- ٣. المحلات ----------
create table if not exists public.shops (
    id           uuid primary key default gen_random_uuid(),
    zone_id      uuid not null references public.zones(id),
    name         text not null,
    logo_url     text,
    phone        text,
    address_text text not null,
    lat          double precision not null,
    lng          double precision not null,
    prep_minutes integer not null default 15 check (prep_minutes between 0 and 240),
    is_open      boolean not null default true,
    wallet_number text,
    external_url  text,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);
create index if not exists shops_zone_idx on public.shops (zone_id);

-- ---------- ٤. أعضاء المحل ----------
create table if not exists public.shop_members (
    shop_id    uuid not null references public.shops(id) on delete cascade,
    profile_id uuid not null references public.profiles(id) on delete cascade,
    is_owner   boolean not null default false,
    created_at timestamptz not null default now(),
    primary key (shop_id, profile_id)
);
create index if not exists shop_members_profile_idx on public.shop_members (profile_id);

-- ---------- ٥. المنتجات ----------
create table if not exists public.products (
    id           uuid primary key default gen_random_uuid(),
    shop_id      uuid not null references public.shops(id) on delete cascade,
    category     text,
    name         text not null,
    description  text,
    price_cents  integer not null check (price_cents >= 0),
    image_url    text,
    is_available boolean not null default true,
    sort_order   integer not null default 0,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);
create index if not exists products_shop_idx on public.products (shop_id, is_available);

-- ---------- ٦. عناوين العميل ----------
create table if not exists public.addresses (
    id           uuid primary key default gen_random_uuid(),
    profile_id   uuid not null references public.profiles(id) on delete cascade,
    label        text,
    address_text text not null,
    lat          double precision not null,
    lng          double precision not null,
    details      text,
    is_default   boolean not null default false,
    created_at   timestamptz not null default now()
);
create index if not exists addresses_profile_idx on public.addresses (profile_id);

-- ---------- ٧. توكنات الإشعارات ----------
create table if not exists public.push_tokens (
    id         uuid primary key default gen_random_uuid(),
    profile_id uuid not null references public.profiles(id) on delete cascade,
    token      text not null unique,
    platform   text check (platform in ('ios','android','web')),
    updated_at timestamptz not null default now()
);
create index if not exists push_tokens_profile_idx on public.push_tokens (profile_id);

-- ---------- ٨. الأوردر ----------
create table if not exists public.orders (
    id                  uuid primary key default gen_random_uuid(),
    code                text not null unique check (code ~ '^[A-Z0-9]{4}$'),
    customer_id         uuid not null references public.profiles(id),
    courier_id          uuid references public.profiles(id),
    zone_id             uuid not null references public.zones(id),
    status              text not null default 'placed'
                        check (status in ('placed','confirmed','ready','assigned','picking_up','delivering','delivered','failed','cancelled')),
    delivery_address_text text not null,
    delivery_lat        double precision not null,
    delivery_lng        double precision not null,
    delivery_notes      text,
    delivery_code       text not null default lpad((floor(random()*10000))::int::text, 4, '0'),
    shops_count         integer not null default 1 check (shops_count between 1 and 10),
    straight_km         numeric(6,2) not null default 0,
    chargeable_km       integer not null default 0,
    delivery_fee_cents  integer not null default 0 check (delivery_fee_cents >= 0),
    basket_total_cents  integer not null default 0 check (basket_total_cents >= 0),
    total_cents         integer generated always as (basket_total_cents + delivery_fee_cents) stored,
    fee_rule            jsonb not null default '{}'::jsonb,
    payment_mode        text not null check (payment_mode in ('cash','wallet')),
    needs_help          boolean not null default false,
    needs_help_at       timestamptz,
    placed_at           timestamptz not null default now(),
    ready_at            timestamptz,
    assigned_at         timestamptz,
    delivered_at        timestamptz,
    closed_at           timestamptz,
    created_at          timestamptz not null default now(),
    updated_at          timestamptz not null default now()
);
create index if not exists orders_customer_idx on public.orders (customer_id, placed_at desc);
create index if not exists orders_courier_idx on public.orders (courier_id, status);
create index if not exists orders_status_idx on public.orders (status, placed_at desc);

-- ---------- ٩. محل جوه السلة ----------
create table if not exists public.order_shops (
    id                  uuid primary key default gen_random_uuid(),
    order_id            uuid not null references public.orders(id) on delete cascade,
    shop_id             uuid not null references public.shops(id),
    position            integer not null check (position between 1 and 10),
    subtotal_cents      integer not null default 0 check (subtotal_cents >= 0),
    status              text not null default 'pending'
                        check (status in ('pending','accepted','preparing','ready','rejected','dropped')),
    payment_method      text not null check (payment_method in ('cash','wallet')),
    payment_status      text not null default 'unpaid'
                        check (payment_status in ('unpaid','cash_paid_to_shop','cash_collected','transfer_claimed','transfer_confirmed','refunded')),
    wallet_number_snapshot text,
    reject_reason       text,
    accepted_at         timestamptz,
    ready_at            timestamptz,
    picked_up_at        timestamptz,
    closed_at           timestamptz,
    created_at          timestamptz not null default now(),
    unique (order_id, shop_id),
    unique (order_id, position)
);
create index if not exists order_shops_shop_idx on public.order_shops (shop_id, status);

-- ---------- ١٠. الأصناف ----------
create table if not exists public.order_items (
    id               uuid primary key default gen_random_uuid(),
    order_id         uuid not null references public.orders(id) on delete cascade,
    order_shop_id    uuid not null references public.order_shops(id) on delete cascade,
    product_id       uuid references public.products(id),
    name             text not null,
    unit_price_cents integer not null check (unit_price_cents >= 0),
    quantity         integer not null check (quantity > 0),
    line_total_cents integer generated always as (unit_price_cents * quantity) stored,
    note             text,
    created_at       timestamptz not null default now()
);
create index if not exists order_items_shop_idx on public.order_items (order_shop_id);

-- ---------- ١١. سجل الأحداث ----------
create table if not exists public.order_events (
    id           bigint generated always as identity primary key,
    order_id     uuid not null references public.orders(id) on delete cascade,
    order_shop_id uuid references public.order_shops(id) on delete cascade,
    actor_id     uuid references public.profiles(id),
    actor_role   text,
    event        text not null,
    from_state   text,
    to_state     text,
    note         text,
    created_at   timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events (order_id, created_at);

-- ---------- ١٢. عروض المناديب ----------
create table if not exists public.order_offers (
    id            uuid primary key default gen_random_uuid(),
    order_id      uuid not null references public.orders(id) on delete cascade,
    courier_id    uuid not null references public.profiles(id),
    stops_count   integer not null default 1 check (stops_count >= 1),
    cash_basket_cents integer not null default 0,
    offered_at    timestamptz not null default now(),
    expires_at    timestamptz not null default now() + interval '60 seconds',
    responded_at  timestamptz,
    response      text check (response in ('accepted','rejected','expired')),
    unique (order_id, courier_id)
);
create index if not exists order_offers_courier_idx on public.order_offers (courier_id, response);

-- ---------- ١٣. الدفعات (دفعة لكل محل) ----------
create table if not exists public.payments (
    id              uuid primary key default gen_random_uuid(),
    order_id        uuid not null references public.orders(id) on delete cascade,
    order_shop_id   uuid not null references public.order_shops(id) on delete cascade,
    method          text not null check (method in ('cash','wallet')),
    status          text not null default 'unpaid'
                    check (status in ('unpaid','cash_paid_to_shop','cash_collected','transfer_claimed','transfer_confirmed','refunded')),
    amount_cents    integer not null check (amount_cents >= 0),
    transfer_reference text,
    claimed_at      timestamptz,
    confirmed_at    timestamptz,
    confirmed_by    uuid references public.profiles(id),
    refunded_at     timestamptz,
    refunded_by     uuid references public.profiles(id),
    note            text,
    created_at      timestamptz not null default now(),
    unique (order_shop_id)
);
create index if not exists payments_order_idx on public.payments (order_id);

-- ---------- ١٤. دفتر الكاش ----------
create table if not exists public.cash_ledger (
    id            uuid primary key default gen_random_uuid(),
    order_id      uuid not null references public.orders(id) on delete cascade,
    order_shop_id uuid references public.order_shops(id) on delete cascade,
    shop_id       uuid references public.shops(id),
    courier_id    uuid not null references public.profiles(id),
    kind          text not null check (kind in ('courier_paid_shop','courier_collected_customer','courier_delivery_earning')),
    amount_cents  integer not null check (amount_cents >= 0),
    status        text not null default 'open' check (status in ('open','settled')),
    settled_at    timestamptz,
    settled_by    uuid references public.profiles(id),
    note          text,
    created_at    timestamptz not null default now(),
    check (kind = 'courier_delivery_earning'
           or (order_shop_id is not null and shop_id is not null))
);
create unique index if not exists cash_ledger_shop_kind_uidx
    on public.cash_ledger (order_shop_id, kind) where order_shop_id is not null;
create unique index if not exists cash_ledger_delivery_uidx
    on public.cash_ledger (order_id) where kind = 'courier_delivery_earning';
create index if not exists cash_ledger_courier_idx on public.cash_ledger (courier_id, status);

-- ---------- ١٥. المناديب ----------
create table if not exists public.couriers (
    profile_id      uuid primary key references public.profiles(id) on delete cascade,
    vehicle_type    text not null default 'motorcycle' check (vehicle_type in ('motorcycle','bicycle','car','on_foot')),
    is_available    boolean not null default false,
    last_lat        double precision,
    last_lng        double precision,
    last_seen_at    timestamptz,
    first_order_at  timestamptz,
    rating_avg      numeric(3,2) not null default 5.00 check (rating_avg between 1 and 5),
    rating_count    integer not null default 0,
    capacity_stops  integer not null default 3 check (capacity_stops >= 1),
    created_at      timestamptz not null default now()
);

-- ---------- ١٦. تقييمات المناديب ----------
create table if not exists public.courier_ratings (
    id          uuid primary key default gen_random_uuid(),
    order_id    uuid not null unique references public.orders(id) on delete cascade,
    courier_id  uuid not null references public.profiles(id),
    customer_id uuid not null references public.profiles(id),
    stars       smallint not null check (stars between 1 and 5),
    note        text,
    created_at  timestamptz not null default now()
);
create index if not exists courier_ratings_courier_idx on public.courier_ratings (courier_id, created_at desc);

-- ============================================================
-- الدوال المساعدة
-- ============================================================

-- دور المستخدم الحالي
create or replace function public.my_role()
returns text language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select role from public.profiles where id = auth.uid()), 'anon') $$;

-- هل المستخدم عضو في المحل ده؟
create or replace function public.is_shop_member(p_shop_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (select 1 from public.shop_members
                   where shop_id = p_shop_id and profile_id = auth.uid())
$$;

-- هل المستخدم عضو في أي محل جوه الأوردر ده؟
create or replace function public.is_order_shop_member(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (
        select 1 from public.order_shops os
        join public.shop_members sm on sm.shop_id = os.shop_id
        where os.order_id = p_order_id and sm.profile_id = auth.uid())
$$;

-- المحل لسه مفيش له أعضاء؟ (أول عضو بيسجّل نفسه)
create or replace function public.shop_has_no_members(p_shop_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select not exists (select 1 from public.shop_members where shop_id = p_shop_id) $$;

-- مين يقدر يشوف بروفايل مين
create or replace function public.can_see_profile(p_profile_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
    select p_profile_id = auth.uid()
        or exists (
            select 1 from public.orders o
            where (o.customer_id = auth.uid() and o.courier_id = p_profile_id)
               or (o.courier_id = auth.uid() and o.customer_id = p_profile_id)
               or (o.customer_id = p_profile_id and exists (
                     select 1 from public.order_shops os
                     where os.order_id = o.id and public.is_shop_member(os.shop_id)))
               or (o.courier_id = p_profile_id and exists (
                     select 1 from public.order_shops os
                     where os.order_id = o.id and public.is_shop_member(os.shop_id)))
        )
$$;

-- المسافة بالكيلو على الخط المستقيم
create or replace function public.haversine_km(
    p_lat1 double precision, p_lng1 double precision,
    p_lat2 double precision, p_lng2 double precision)
returns numeric language sql immutable
as $$
    select round((6371.0088 * 2 * asin(sqrt(
        power(sin(radians(p_lat2 - p_lat1) / 2), 2)
        + cos(radians(p_lat1)) * cos(radians(p_lat2))
          * power(sin(radians(p_lng2 - p_lng1) / 2), 2)
    )))::numeric, 3)
$$;

-- النقطة جوه الزون؟
create or replace function public.point_in_zone(
    p_zone_id uuid, p_lat double precision, p_lng double precision)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
    select public.haversine_km(z.center_lat, z.center_lng, p_lat, p_lng) * 1000 <= z.radius_m
    from public.zones z where z.id = p_zone_id
$$;

-- الكيلومترات اللي بتتحاسب: الخط المستقيم × معامل الطريق، مقرّبة لأعلى كيلو
create or replace function public.chargeable_km(p_zone_id uuid, p_straight_km numeric)
returns integer language sql stable security definer set search_path = public, pg_temp
as $$
    select greatest(1, ceil(p_straight_km * z.road_factor)::integer)
    from public.zones z where z.id = p_zone_id
$$;

-- سعر التوصيل: ١٥ جنيه + ٦ لكل كيلومتر محسوب، وأقل من الحد الأدنى مرفوض
create or replace function public.delivery_fee_cents(p_zone_id uuid, p_straight_km numeric)
returns integer language sql stable security definer set search_path = public, pg_temp
as $$
    select greatest(z.min_fee_cents,
                    z.base_fee_cents + z.per_km_cents * public.chargeable_km(z.id, p_straight_km))
    from public.zones z where z.id = p_zone_id
$$;

-- سقف المندوب بالمحطات: المدة والتقييم مع بعض
create or replace function public.courier_base_capacity(p_first_order_at timestamptz)
returns integer language sql stable
as $$
    select case
        when p_first_order_at is null then 3
        when now() >= p_first_order_at + interval '30 days' then 10
        when now() >= p_first_order_at + interval '7 days' then 5
        else 3
    end
$$;

create or replace function public.courier_capacity_for(p_first_order_at timestamptz, p_rating numeric)
returns integer language sql stable
as $$
    select greatest(1, case
        when p_rating >= 4.5 then b
        when p_rating >= 4.0 then floor(b * 0.75)::integer
        when p_rating >= 3.5 then floor(b * 0.50)::integer
        else floor(b * 0.30)::integer
    end)
    from (select public.courier_base_capacity(p_first_order_at) as b) t
$$;

create or replace function public.courier_capacity_stops(p_profile_id uuid)
returns integer language sql stable security definer set search_path = public, pg_temp
as $$
    select public.courier_capacity_for(c.first_order_at, c.rating_avg)
    from public.couriers c where c.profile_id = p_profile_id
$$;

-- المحطات اللي في إيد المندوب دلوقتي
create or replace function public.courier_active_stops(p_profile_id uuid)
returns integer language sql stable security definer set search_path = public, pg_temp
as $$
    select coalesce(sum(o.shops_count), 0)::integer
    from public.orders o
    where o.courier_id = p_profile_id
      and o.status in ('assigned','picking_up','delivering')
$$;

-- الكاش المفتوح اللي على المندوب دلوقتي
create or replace function public.courier_open_cash_cents(p_profile_id uuid)
returns integer language sql stable security definer set search_path = public, pg_temp
as $$
    select coalesce(sum(case when kind = 'courier_paid_shop' then amount_cents
                              when kind = 'courier_collected_customer' then -amount_cents
                              else 0 end), 0)::integer
    from public.cash_ledger
    where courier_id = p_profile_id and status = 'open'
$$;

-- التقييم بيتحرك لوحده مع كل تقييم جديد (متوسط آخر ٥٠ تقييم)
create or replace function public.refresh_courier_rating()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_avg   numeric;
    v_count integer;
    v_first timestamptz;
begin
    select round(avg(stars), 2), count(*) into v_avg, v_count
    from (select stars from public.courier_ratings
          where courier_id = new.courier_id
          order by created_at desc limit 50) t;

    select first_order_at into v_first
    from public.couriers where profile_id = new.courier_id;

    update public.couriers
       set rating_avg = coalesce(v_avg, 5.00),
           rating_count = v_count,
           capacity_stops = public.courier_capacity_for(v_first, coalesce(v_avg, 5.00))
     where profile_id = new.courier_id;
    return new;
end $$;

drop trigger if exists courier_ratings_refresh on public.courier_ratings;
create trigger courier_ratings_refresh
after insert on public.courier_ratings
for each row execute function public.refresh_courier_rating();

-- الدور ما يتغيّرش بعد الإنشاء غير بإيد الـops
create or replace function public.guard_profile_role()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if new.role <> old.role and public.my_role() <> 'ops' then
        raise exception 'ROLE_CHANGE_NOT_ALLOWED';
    end if;
    new.updated_at := now();
    return new;
end $$;

drop trigger if exists profiles_role_guard on public.profiles;
create trigger profiles_role_guard
before update on public.profiles
for each row execute function public.guard_profile_role();

-- المندوب: متاح ولا مش متاح
create or replace function public.courier_set_availability(p_available boolean)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    update public.couriers set is_available = p_available where profile_id = auth.uid();
    if not found then raise exception 'COURIER_NOT_FOUND'; end if;
end $$;

-- المندوب: آخر موقع
create or replace function public.courier_set_location(p_lat double precision, p_lng double precision)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    update public.couriers
       set last_lat = p_lat, last_lng = p_lng, last_seen_at = now()
     where profile_id = auth.uid();
    if not found then raise exception 'COURIER_NOT_FOUND'; end if;
end $$;

-- ============================================================
-- دالة تغيير حالة الأوردر — كل نقلة بتمر من هنا
-- ============================================================
create or replace function public.order_transition(
    p_order_id uuid,
    p_target text,
    p_note text default null,
    p_code text default null,
    p_courier_id uuid default null)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_order    public.orders;
    v_actor    uuid := auth.uid();
    v_role     text := public.my_role();
    v_ops      boolean := (public.my_role() = 'ops');
    v_customer boolean;
    v_courier  boolean;
    v_blocking integer;
    v_notready integer;
    v_unclosed integer;
    v_picked   integer;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.status = p_target then raise exception 'ORDER_ALREADY_%', p_target; end if;
    if v_order.status in ('delivered','cancelled','failed') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    v_customer := (v_order.customer_id = v_actor);
    v_courier  := (v_order.courier_id is not null and v_order.courier_id = v_actor);

    if p_target = 'confirmed' then
        if v_order.status <> 'placed' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or public.is_order_shop_member(p_order_id)) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_blocking from public.order_shops
         where order_id = p_order_id and status in ('pending','rejected');
        if v_blocking > 0 then raise exception 'SHOPS_NOT_ALL_ACCEPTED'; end if;

    elsif p_target = 'ready' then
        if v_order.status <> 'confirmed' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or public.is_order_shop_member(p_order_id)) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_notready from public.order_shops
         where order_id = p_order_id and status <> 'dropped' and status <> 'ready';
        if v_notready > 0 then raise exception 'SHOPS_NOT_ALL_READY'; end if;

    elsif p_target = 'assigned' then
        if v_order.status <> 'ready' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if v_ops then
            if p_courier_id is null then raise exception 'COURIER_REQUIRED'; end if;
        else
            if v_role <> 'courier' then raise exception 'NOT_ALLOWED'; end if;
            if not exists (select 1 from public.order_offers
                           where order_id = p_order_id
                             and courier_id = v_actor and response = 'accepted') then
                raise exception 'NO_ACCEPTED_OFFER';
            end if;
            p_courier_id := v_actor;
        end if;
        update public.orders
           set courier_id = p_courier_id, assigned_at = now(), updated_at = now()
         where id = p_order_id;
        update public.couriers
           set first_order_at = coalesce(first_order_at, now())
         where profile_id = p_courier_id;

    elsif p_target = 'picking_up' then
        if v_order.status <> 'assigned' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_picked from public.order_shops
         where order_id = p_order_id and picked_up_at is not null;
        if v_picked = 0 then raise exception 'NOTHING_PICKED_UP_YET'; end if;

    elsif p_target = 'delivering' then
        if v_order.status not in ('picking_up','assigned') then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_blocking from public.order_shops
         where order_id = p_order_id and status <> 'dropped' and picked_up_at is null;
        if v_blocking > 0 then raise exception 'SHOPS_NOT_ALL_PICKED_UP'; end if;

    elsif p_target = 'delivered' then
        if v_order.status <> 'delivering' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if v_ops then
            null;
        elsif v_courier then
            if p_code is null or p_code <> v_order.delivery_code then
                raise exception 'WRONG_DELIVERY_CODE';
            end if;
        else
            raise exception 'NOT_ALLOWED';
        end if;
        -- الدفع لازم يكون مقفول لكل محل قبل التسليم
        select count(*) into v_unclosed from public.order_shops
         where order_id = p_order_id
           and status <> 'dropped'
           and payment_status not in ('cash_collected','transfer_confirmed');
        if v_unclosed > 0 then raise exception 'PAYMENT_NOT_CLOSED'; end if;

    elsif p_target = 'failed' then
        if v_order.status not in ('assigned','picking_up','delivering') then
            raise exception 'BAD_FROM_%', v_order.status;
        end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        if p_note is null or length(btrim(p_note)) = 0 then raise exception 'NOTE_REQUIRED'; end if;

    elsif p_target = 'cancelled' then
        if v_order.status not in ('placed','confirmed','ready','assigned') then
            raise exception 'BAD_FROM_%', v_order.status;
        end if;
        if not (v_ops or v_customer) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_picked from public.order_shops
         where order_id = p_order_id and picked_up_at is not null;
        if v_picked > 0 then raise exception 'ALREADY_PICKED_UP_CANNOT_CANCEL'; end if;

    else
        raise exception 'UNKNOWN_TARGET_%', p_target;
    end if;

    update public.orders
       set status = p_target,
           updated_at = now(),
           ready_at = case when p_target = 'ready' then now() else ready_at end,
           delivered_at = case when p_target = 'delivered' then now() else delivered_at end,
           closed_at = case when p_target in ('delivered','cancelled','failed') then now() else closed_at end
     where id = p_order_id;

    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null
       and p_target in ('delivered','cancelled','failed');

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, v_actor, v_role, 'order_' || p_target, v_order.status, p_target, p_note);

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $$;

-- ============================================================
-- دالة تغيير حالة محل واحد جوه السلة
-- ============================================================
create or replace function public.order_shop_transition(
    p_order_shop_id uuid,
    p_target text,
    p_note text default null)
returns public.order_shops
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop     public.order_shops;
    v_order    public.orders;
    v_role     text := public.my_role();
    v_ops      boolean := (public.my_role() = 'ops');
    v_member   boolean;
    v_customer boolean;
    v_blocking integer;
    v_notready integer;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    v_member   := public.is_shop_member(v_shop.shop_id);
    v_customer := (v_order.customer_id = auth.uid());

    if p_target = 'accepted' then
        if v_shop.status <> 'pending' then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        update public.order_shops set status = 'accepted', accepted_at = now()
         where id = p_order_shop_id;

    elsif p_target = 'preparing' then
        if v_shop.status <> 'accepted' then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        update public.order_shops set status = 'preparing' where id = p_order_shop_id;

    elsif p_target = 'ready' then
        if v_shop.status not in ('accepted','preparing') then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        update public.order_shops set status = 'ready', ready_at = now()
         where id = p_order_shop_id;

    elsif p_target = 'rejected' then
        if v_shop.status not in ('pending','accepted','preparing') then
            raise exception 'BAD_FROM_%', v_shop.status;
        end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        if p_note is null or length(btrim(p_note)) = 0 then raise exception 'REASON_REQUIRED'; end if;
        update public.order_shops set status = 'rejected', reject_reason = p_note
         where id = p_order_shop_id;

    elsif p_target = 'dropped' then
        if v_shop.status in ('rejected','dropped') then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if v_shop.picked_up_at is not null then raise exception 'ALREADY_PICKED_UP'; end if;
        if not (v_ops or v_customer) then raise exception 'NOT_ALLOWED'; end if;
        if v_order.status not in ('placed','confirmed','ready','assigned') then
            raise exception 'ORDER_TOO_LATE_%', v_order.status;
        end if;
        update public.order_shops set status = 'dropped' where id = p_order_shop_id;

    else
        raise exception 'UNKNOWN_TARGET_%', p_target;
    end if;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state, note)
    values (v_order.id, p_order_shop_id, auth.uid(), v_role, 'shop_' || p_target, v_shop.status, p_target, p_note);

    -- الأوردر بيتحرك لوحده لما المحلات تتحرك
    if p_target in ('accepted','preparing','ready') and v_order.status = 'placed' then
        select count(*) into v_blocking from public.order_shops
         where order_id = v_order.id and status in ('pending','rejected');
        if v_blocking = 0 then
            perform public.order_transition(v_order.id, 'confirmed', 'all shops accepted');
        end if;
    end if;

    select * into v_order from public.orders where id = v_order.id;
    if p_target = 'ready' and v_order.status = 'confirmed' then
        select count(*) into v_notready from public.order_shops
         where order_id = v_order.id and status <> 'dropped' and status <> 'ready';
        if v_notready = 0 then
            perform public.order_transition(v_order.id, 'ready', 'all shops ready');
        end if;
    end if;

    select * into v_shop from public.order_shops where id = p_order_shop_id;
    return v_shop;
end $$;

-- ============================================================
-- المندوب استلم من محل
-- ============================================================
create or replace function public.order_shop_pickup(p_order_shop_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_done  integer;
    v_total integer;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    if not (public.my_role() = 'ops' or v_order.courier_id = auth.uid()) then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;
    if v_shop.status <> 'ready' then raise exception 'SHOP_NOT_READY_%', v_shop.status; end if;
    if v_shop.picked_up_at is not null then raise exception 'ALREADY_PICKED_UP'; end if;
    if v_order.status not in ('assigned','picking_up') then
        raise exception 'ORDER_NOT_IN_PICKUP_%', v_order.status;
    end if;

    update public.order_shops set picked_up_at = now() where id = p_order_shop_id;

    if v_shop.payment_method = 'cash' then
        update public.order_shops set payment_status = 'cash_paid_to_shop'
         where id = p_order_shop_id;
        insert into public.cash_ledger (order_id, order_shop_id, shop_id, courier_id, kind, amount_cents)
        values (v_order.id, v_shop.id, v_shop.shop_id, v_order.courier_id,
                'courier_paid_shop', v_shop.subtotal_cents)
        on conflict do nothing;
        update public.payments set status = 'cash_paid_to_shop'
         where order_shop_id = p_order_shop_id and method = 'cash';
    end if;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state)
    values (v_order.id, v_shop.id, auth.uid(), public.my_role(), 'shop_picked_up', 'ready', 'picked_up');

    select count(*) filter (where picked_up_at is not null), count(*)
      into v_done, v_total
      from public.order_shops where order_id = v_order.id and status <> 'dropped';

    if v_order.status = 'assigned' then
        perform public.order_transition(v_order.id, 'picking_up');
    end if;
    if v_done >= v_total then
        perform public.order_transition(v_order.id, 'delivering');
    end if;
end $$;

-- ============================================================
-- الدفع: كاش وتأكيد التحويل
-- ============================================================
create or replace function public.payment_claim_transfer(p_order_shop_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    if v_order.customer_id <> auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_shop.payment_method <> 'wallet' then raise exception 'NOT_A_TRANSFER_SHOP'; end if;
    if v_shop.payment_status not in ('unpaid','transfer_claimed') then
        raise exception 'PAYMENT_ALREADY_%', v_shop.payment_status;
    end if;

    update public.order_shops set payment_status = 'transfer_claimed'
     where id = p_order_shop_id;

    insert into public.payments (order_id, order_shop_id, method, status, amount_cents, claimed_at)
    values (v_order.id, p_order_shop_id, 'wallet', 'transfer_claimed', v_shop.subtotal_cents, now())
    on conflict (order_shop_id) do update
        set status = 'transfer_claimed', claimed_at = now();

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state)
    values (v_order.id, p_order_shop_id, auth.uid(), public.my_role(),
            'transfer_claimed', v_shop.payment_status, 'transfer_claimed');
end $$;

create or replace function public.payment_confirm_transfer(p_order_shop_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    if not (public.my_role() = 'ops' or public.is_shop_member(v_shop.shop_id)) then
        raise exception 'NOT_ALLOWED';
    end if;
    if v_shop.payment_method <> 'wallet' then raise exception 'NOT_A_TRANSFER_SHOP'; end if;
    if v_shop.payment_status = 'transfer_confirmed' then raise exception 'ALREADY_CONFIRMED'; end if;
    if v_shop.payment_status not in ('transfer_claimed','unpaid') then
        raise exception 'BAD_FROM_%', v_shop.payment_status;
    end if;

    update public.order_shops set payment_status = 'transfer_confirmed'
     where id = p_order_shop_id;

    insert into public.payments (order_id, order_shop_id, method, status, amount_cents,
                                 confirmed_at, confirmed_by)
    values (v_order.id, p_order_shop_id, 'wallet', 'transfer_confirmed', v_shop.subtotal_cents,
            now(), auth.uid())
    on conflict (order_shop_id) do update
        set status = 'transfer_confirmed', confirmed_at = now(), confirmed_by = auth.uid();

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state)
    values (v_order.id, p_order_shop_id, auth.uid(), public.my_role(),
            'transfer_confirmed', v_shop.payment_status, 'transfer_confirmed');
end $$;

-- المندوب بيقبض من العميل عند التسليم
create or replace function public.payment_collect_cash(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_shop  record;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if not (public.my_role() = 'ops' or v_order.courier_id = auth.uid()) then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;
    if v_order.status not in ('picking_up','delivering') then
        raise exception 'ORDER_NOT_IN_DELIVERY_%', v_order.status;
    end if;

    for v_shop in
        select * from public.order_shops
         where order_id = p_order_id and status <> 'dropped' and payment_method = 'cash'
    loop
        update public.order_shops set payment_status = 'cash_collected'
         where id = v_shop.id;
        insert into public.cash_ledger (order_id, order_shop_id, shop_id, courier_id, kind, amount_cents)
        values (p_order_id, v_shop.id, v_shop.shop_id, v_order.courier_id,
                'courier_collected_customer', v_shop.subtotal_cents)
        on conflict do nothing;
        insert into public.payments (order_id, order_shop_id, method, status, amount_cents)
        values (p_order_id, v_shop.id, 'cash', 'cash_collected', v_shop.subtotal_cents)
        on conflict (order_shop_id) do update set status = 'cash_collected';
    end loop;

    insert into public.cash_ledger (order_id, courier_id, kind, amount_cents)
    values (p_order_id, v_order.courier_id, 'courier_delivery_earning', v_order.delivery_fee_cents)
    on conflict do nothing;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), public.my_role(), 'cash_collected',
            'collected from customer');
end $$;

-- ============================================================
-- قبول العرض: السلة كلها مرة واحدة، وبسقف المحطات
-- ============================================================
create or replace function public.accept_offer(p_offer_id uuid)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_offer   public.order_offers;
    v_order   public.orders;
    v_zone    public.zones;
    v_cap     integer;
    v_stops   integer;
    v_baskets integer;
    v_cash    integer;
begin
    select * into v_offer from public.order_offers where id = p_offer_id for update;
    if not found then raise exception 'OFFER_NOT_FOUND'; end if;
    if v_offer.courier_id <> auth.uid() then raise exception 'NOT_YOUR_OFFER'; end if;
    if v_offer.response is not null then raise exception 'OFFER_ALREADY_%', v_offer.response; end if;
    if v_offer.expires_at < now() then
        update public.order_offers set response = 'expired', responded_at = now()
         where id = p_offer_id;
        raise exception 'OFFER_EXPIRED';
    end if;

    select * into v_order from public.orders where id = v_offer.order_id for update;
    if v_order.status <> 'ready' then raise exception 'ORDER_NOT_READY_%', v_order.status; end if;
    if not exists (select 1 from public.couriers
                   where profile_id = auth.uid() and is_available) then
        raise exception 'COURIER_NOT_AVAILABLE';
    end if;

    v_cap   := public.courier_capacity_stops(auth.uid());
    v_stops := public.courier_active_stops(auth.uid());
    if v_stops + v_order.shops_count > v_cap then
        raise exception 'CAPACITY_EXCEEDED capacity=% active=%', v_cap, v_stops;
    end if;

    select count(*) into v_baskets from public.orders
     where courier_id = auth.uid()
       and status in ('assigned','picking_up','delivering')
       and shops_count > 1;
    if v_order.shops_count > 1 and v_baskets >= 2 then
        raise exception 'BASKET_LIMIT_REACHED';
    end if;

    if v_order.payment_mode = 'cash' then
        select * into v_zone from public.zones where id = v_order.zone_id;
        v_cash := public.courier_open_cash_cents(auth.uid());
        if v_cash + v_order.basket_total_cents > v_zone.courier_cash_limit_cents then
            raise exception 'CASH_LIMIT_REACHED open=% basket=%', v_cash, v_order.basket_total_cents;
        end if;
    end if;

    update public.order_offers set response = 'accepted', responded_at = now()
     where id = p_offer_id;
    update public.order_offers set response = 'expired', responded_at = now()
     where order_id = v_offer.order_id and response is null and id <> p_offer_id;

    return public.order_transition(v_offer.order_id, 'assigned', null, null, auth.uid());
end $$;

-- الأوردر علّق: مفيش مندوب في ٣ دقايق
create or replace function public.order_flag_needs_help(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    update public.orders set needs_help = true, needs_help_at = now(), updated_at = now()
     where id = p_order_id and status = 'ready' and courier_id is null;
    if not found then raise exception 'ORDER_NOT_WAITING'; end if;
    insert into public.order_events (order_id, actor_id, actor_role, event)
    values (p_order_id, auth.uid(), 'ops', 'needs_help');
end $$;

-- ============================================================
-- دوال مساعدة للصلاحيات
-- ============================================================
create or replace function public.is_ops()
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select public.my_role() = 'ops' $$;

create or replace function public.has_live_offer(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (select 1 from public.order_offers
                   where order_id = p_order_id
                     and courier_id = auth.uid()
                     and response is null
                     and expires_at > now())
$$;

create or replace function public.can_see_order(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (
        select 1 from public.orders o
        where o.id = p_order_id
          and (o.customer_id = auth.uid()
               or o.courier_id = auth.uid()
               or public.is_order_shop_member(o.id)
               or public.has_live_offer(o.id))
    )
$$;

create or replace function public.can_see_order_shop(p_order_shop_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (
        select 1 from public.order_shops os
        join public.orders o on o.id = os.order_id
        where os.id = p_order_shop_id
          and (o.customer_id = auth.uid()
               or o.courier_id = auth.uid()
               or public.is_shop_member(os.shop_id)
               or public.has_live_offer(o.id))
    )
$$;

create or replace function public.owns_delivered_order(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (select 1 from public.orders
                   where id = p_order_id
                     and customer_id = auth.uid()
                     and status = 'delivered')
$$;

-- ============================================================
-- صلاحيات الصفوف (RLS) — أربع أدوار
-- ============================================================
alter table public.zones            enable row level security;
alter table public.profiles         enable row level security;
alter table public.shops            enable row level security;
alter table public.shop_members     enable row level security;
alter table public.products         enable row level security;
alter table public.addresses        enable row level security;
alter table public.push_tokens      enable row level security;
alter table public.orders           enable row level security;
alter table public.order_shops      enable row level security;
alter table public.order_items      enable row level security;
alter table public.order_events     enable row level security;
alter table public.order_offers     enable row level security;
alter table public.payments         enable row level security;
alter table public.cash_ledger      enable row level security;
alter table public.couriers         enable row level security;
alter table public.courier_ratings  enable row level security;

-- zones
drop policy if exists zones_read on public.zones;
create policy zones_read on public.zones for select to authenticated
    using (is_active or public.is_ops());
drop policy if exists zones_write on public.zones;
create policy zones_write on public.zones for all to authenticated
    using (public.is_ops()) with check (public.is_ops());

-- profiles
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
    using (public.can_see_profile(id) or public.is_ops());
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated
    with check (id = auth.uid() and role in ('customer','shop'));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
    using (id = auth.uid() or public.is_ops())
    with check (id = auth.uid() or public.is_ops());

-- shops
drop policy if exists shops_read on public.shops;
create policy shops_read on public.shops for select to authenticated using (true);
drop policy if exists shops_insert on public.shops;
create policy shops_insert on public.shops for insert to authenticated
    with check (public.is_ops() or public.my_role() = 'shop');
drop policy if exists shops_update on public.shops;
create policy shops_update on public.shops for update to authenticated
    using (public.is_ops() or public.is_shop_member(id))
    with check (public.is_ops() or public.is_shop_member(id));
drop policy if exists shops_delete on public.shops;
create policy shops_delete on public.shops for delete to authenticated
    using (public.is_ops());

-- shop_members
drop policy if exists shop_members_read on public.shop_members;
create policy shop_members_read on public.shop_members for select to authenticated
    using (profile_id = auth.uid() or public.is_shop_member(shop_id) or public.is_ops());
drop policy if exists shop_members_insert on public.shop_members;
create policy shop_members_insert on public.shop_members for insert to authenticated
    with check (public.is_ops()
                or (profile_id = auth.uid()
                    and (public.shop_has_no_members(shop_id) or public.is_shop_member(shop_id))));
drop policy if exists shop_members_delete on public.shop_members;
create policy shop_members_delete on public.shop_members for delete to authenticated
    using (public.is_ops() or profile_id = auth.uid());

-- products
drop policy if exists products_read on public.products;
create policy products_read on public.products for select to authenticated using (true);
drop policy if exists products_write on public.products;
create policy products_write on public.products for all to authenticated
    using (public.is_ops() or public.is_shop_member(shop_id))
    with check (public.is_ops() or public.is_shop_member(shop_id));

-- addresses
drop policy if exists addresses_own on public.addresses;
create policy addresses_own on public.addresses for all to authenticated
    using (profile_id = auth.uid() or public.is_ops())
    with check (profile_id = auth.uid() or public.is_ops());

-- push_tokens
drop policy if exists push_tokens_own on public.push_tokens;
create policy push_tokens_own on public.push_tokens for all to authenticated
    using (profile_id = auth.uid() or public.is_ops())
    with check (profile_id = auth.uid() or public.is_ops());

-- orders: قراءة بس. مفيش insert ولا update من التطبيق خالص.
drop policy if exists orders_read on public.orders;
create policy orders_read on public.orders for select to authenticated
    using (public.can_see_order(id) or public.is_ops());

-- order_shops
drop policy if exists order_shops_read on public.order_shops;
create policy order_shops_read on public.order_shops for select to authenticated
    using (public.can_see_order_shop(id) or public.is_ops());

-- order_items: المحل يشوف حاجته هو بس
drop policy if exists order_items_read on public.order_items;
create policy order_items_read on public.order_items for select to authenticated
    using (public.can_see_order_shop(order_shop_id) or public.is_ops());

-- order_events
drop policy if exists order_events_read on public.order_events;
create policy order_events_read on public.order_events for select to authenticated
    using (public.can_see_order(order_id) or public.is_ops());

-- order_offers: المندوب يشوف عروضه هو بس
drop policy if exists order_offers_read on public.order_offers;
create policy order_offers_read on public.order_offers for select to authenticated
    using (courier_id = auth.uid() or public.is_ops());

-- payments
drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated
    using (public.can_see_order_shop(order_shop_id) or public.is_ops());

-- cash_ledger
drop policy if exists cash_ledger_read on public.cash_ledger;
create policy cash_ledger_read on public.cash_ledger for select to authenticated
    using (courier_id = auth.uid()
           or public.is_ops()
           or (order_shop_id is not null and public.can_see_order_shop(order_shop_id)));

-- couriers
drop policy if exists couriers_read on public.couriers;
create policy couriers_read on public.couriers for select to authenticated
    using (profile_id = auth.uid() or public.is_ops() or public.can_see_profile(profile_id));
drop policy if exists couriers_ops_write on public.couriers;
create policy couriers_ops_write on public.couriers for all to authenticated
    using (public.is_ops()) with check (public.is_ops());

-- courier_ratings
drop policy if exists courier_ratings_read on public.courier_ratings;
create policy courier_ratings_read on public.courier_ratings for select to authenticated
    using (courier_id = auth.uid() or customer_id = auth.uid() or public.is_ops());
drop policy if exists courier_ratings_insert on public.courier_ratings;
create policy courier_ratings_insert on public.courier_ratings for insert to authenticated
    with check (customer_id = auth.uid()
                and public.owns_delivered_order(order_id)
                and exists (select 1 from public.orders o
                            where o.id = courier_ratings.order_id
                              and o.courier_id = courier_ratings.courier_id));

-- ============================================================
-- الصلاحيات على مستوى الجداول والدوال
-- ============================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- ============================================================
-- Realtime
-- ============================================================
alter table public.orders replica identity full;
alter table public.order_shops replica identity full;

do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        begin
            alter publication supabase_realtime add table public.orders;
        exception when duplicate_object then null;
        end;
        begin
            alter publication supabase_realtime add table public.order_shops;
        exception when duplicate_object then null;
        end;
    end if;
end $$;

-- ============================================================
-- صف الزون: مدرسة الحياه الإسلاميه الخاصه، سرياقوس، مركز الخانكة
-- ٧ كيلو نصف قطر، توصيل ١٥ جنيه + ٦ لكل كيلومتر على طول الطريق، أقصى ٣ محلات
-- ============================================================
insert into public.zones (
    id, name, center_lat, center_lng, radius_m,
    base_fee_cents, per_km_cents, min_fee_cents, road_factor,
    max_route_km, max_shops_per_order, max_cash_basket_cents, courier_cash_limit_cents
) values (
    '00000000-0000-4000-8000-000000000001',
    'زون الإطلاق — سرياقوس والخانكة',
    30.1894963, 31.3513345, 7000,
    1500, 600, 2100, 1.30,
    12.00, 3, 80000, 100000
) on conflict (id) do nothing;

comment on table public.orders is 'الأوردر: سلة من محل أو أكتر، مندوب واحد، عنوان واحد. الحالة بتتغير من order_transition بس.';
comment on table public.order_shops is 'كل محل جوه السلة: ترتيبه في الطريق، حالته، ودفعته لوحده.';
comment on table public.cash_ledger is 'دفتر الكاش: كل صف بيتقفل بسببه مكتوب، مش بالكلام.';

notify pgrst, 'reload schema';
