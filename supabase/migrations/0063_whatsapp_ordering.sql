-- 0063 الأوردر على واتساب: جلسة لكل رقم، حساب بيتعمل من الرقم، والأوردر بيتكتب
-- بنفس دالة الأوردر بتاعة التطبيق عشان يروح للمندوبين زي أي أوردر تاني.
-- كل الدوال هنا للسيرفر بس (service_role): الشات مش بيكلم الجدول مباشرة.

alter table public.orders add column if not exists source text not null default 'app';
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('app', 'whatsapp'));

create table if not exists public.whatsapp_sessions (
    wa_phone      text primary key,
    profile_id    uuid references public.profiles(id) on delete cascade,
    display_name  text,
    step          text not null default 'menu',
    shop_id       uuid references public.shops(id) on delete set null,
    cart          jsonb not null default '[]'::jsonb,
    address_text  text,
    lat           double precision,
    lng           double precision,
    last_order_id uuid references public.orders(id) on delete set null,
    updated_at    timestamptz not null default now()
);

alter table public.whatsapp_sessions enable row level security;

-- الحساب بيتعمل من رقم الواتساب نفسه لو مش موجود. الرقم هو الحساب.
create or replace function public._wa_ensure_account(p_phone text, p_name text)
returns uuid language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
    v_norm  text := public.normalize_phone(p_phone);
    v_uid   uuid;
    v_email text;
begin
    if v_norm is null then raise exception 'BAD_PHONE'; end if;

    select id into v_uid from public.profiles where phone = v_norm order by created_at limit 1;
    if v_uid is not null then
        if nullif(btrim(coalesce(p_name, '')), '') is not null then
            update public.profiles set full_name = coalesce(nullif(btrim(full_name), ''), btrim(p_name))
             where id = v_uid;
        end if;
        return v_uid;
    end if;

    v_email := 'wa' || regexp_replace(v_norm, '\D', '', 'g') || '@phone.delivery.app';

    select id into v_uid from auth.users where email = v_email;
    if v_uid is null then
        v_uid := gen_random_uuid();
        insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                                email_confirmed_at, created_at, updated_at,
                                raw_app_meta_data, raw_user_meta_data)
        values (v_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
                v_email,
                extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')),
                now(), now(), now(),
                '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb);
    end if;

    insert into public.profiles (id, role, full_name, phone, number_confirmed, number_proven_by)
    values (v_uid, 'customer', nullif(btrim(coalesce(p_name, '')), ''), v_norm, true, 'whatsapp')
    on conflict (id) do update
        set phone = coalesce(public.profiles.phone, excluded.phone),
            full_name = coalesce(nullif(btrim(public.profiles.full_name), ''), excluded.full_name);

    return v_uid;
end $$;

-- بداية أي رسالة: الحساب والجلسة.
create or replace function public.wa_session(p_phone text, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_uid uuid := public._wa_ensure_account(p_phone, p_name);
    v_s   public.whatsapp_sessions;
begin
    insert into public.whatsapp_sessions (wa_phone, profile_id, display_name)
    values (public.normalize_phone(p_phone), v_uid, nullif(btrim(coalesce(p_name, '')), ''))
    on conflict (wa_phone) do update
        set profile_id = excluded.profile_id,
            display_name = coalesce(excluded.display_name, public.whatsapp_sessions.display_name),
            updated_at = now();

    select * into v_s from public.whatsapp_sessions where wa_phone = public.normalize_phone(p_phone);

    return jsonb_build_object(
        'profile_id', v_s.profile_id,
        'name', v_s.display_name,
        'step', v_s.step,
        'shop_id', v_s.shop_id,
        'cart', v_s.cart,
        'address_text', v_s.address_text,
        'has_location', (v_s.lat is not null and v_s.lng is not null)
    );
end $$;

-- المحلات المفتوحة في الزون.
create or replace function public.wa_shops()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_zone uuid;
    v_rows jsonb;
begin
    select id into v_zone from public.zones where is_active order by created_at limit 1;
    if v_zone is null then return '[]'::jsonb; end if;

    select coalesce(jsonb_agg(row_to_json(x) order by x.name), '[]'::jsonb)
      into v_rows
      from (
        select s.id, s.name, s.category, s.prep_minutes
          from public.shops s
         where s.zone_id = v_zone
           and s.is_open
         order by s.name
         limit 10
      ) x;

    return v_rows;
end $$;

-- منيو محل واحد بالأصناف المتاحة.
create or replace function public.wa_shop_menu(p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_rows jsonb;
    v_shop jsonb;
begin
    select jsonb_build_object('id', s.id, 'name', s.name) into v_shop
      from public.shops s where s.id = p_shop and s.is_open;
    if v_shop is null then raise exception 'SHOP_CLOSED'; end if;

    select coalesce(jsonb_agg(row_to_json(x) order by x.name), '[]'::jsonb)
      into v_rows
      from (
        select p.id, p.name, p.price_cents
          from public.products p
         where p.shop_id = p_shop and p.is_available
         order by p.name
         limit 10
      ) x;

    return jsonb_build_object('shop', v_shop, 'items', v_rows);
end $$;

-- إضافة صنف للسلة: صنف واحد في المرة، والكمية بتتجمع.
create or replace function public.wa_add_item(p_phone text, p_product uuid, p_qty integer default 1)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_prod  public.products;
    v_cart  jsonb;
    v_row   jsonb;
    v_new   jsonb := '[]'::jsonb;
    v_found boolean := false;
begin
    select * into v_prod from public.products where id = p_product and is_available;
    if v_prod.id is null then raise exception 'PRODUCT_UNAVAILABLE'; end if;

    select cart into v_cart from public.whatsapp_sessions where wa_phone = v_phone;
    if v_cart is null then raise exception 'NO_SESSION'; end if;

    for v_row in select * from jsonb_array_elements(v_cart) loop
        if (v_row->>'product_id')::uuid = p_product then
            v_new := v_new || jsonb_build_array(jsonb_build_object(
                'product_id', p_product,
                'quantity', least((v_row->>'quantity')::int + greatest(p_qty, 1), 99)));
            v_found := true;
        else
            v_new := v_new || jsonb_build_array(v_row);
        end if;
    end loop;

    if not v_found then
        v_new := v_new || jsonb_build_array(jsonb_build_object(
            'product_id', p_product, 'quantity', greatest(p_qty, 1)));
    end if;

    update public.whatsapp_sessions
       set cart = v_new, shop_id = v_prod.shop_id, step = 'cart', updated_at = now()
     where wa_phone = v_phone;

    return public.wa_cart(p_phone);
end $$;

-- السلة بالأسعار من الجدول، مش من الشات.
create or replace function public.wa_cart(p_phone text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_s     public.whatsapp_sessions;
    v_lines jsonb := '[]'::jsonb;
    v_total integer := 0;
    v_row   jsonb;
    v_prod  public.products;
begin
    select * into v_s from public.whatsapp_sessions where wa_phone = v_phone;
    if v_s.wa_phone is null then raise exception 'NO_SESSION'; end if;

    for v_row in select * from jsonb_array_elements(v_s.cart) loop
        select * into v_prod from public.products where id = (v_row->>'product_id')::uuid;
        if v_prod.id is not null then
            v_lines := v_lines || jsonb_build_array(jsonb_build_object(
                'product_id', v_prod.id,
                'name', v_prod.name,
                'quantity', (v_row->>'quantity')::int,
                'unit_price_cents', v_prod.price_cents,
                'line_total_cents', v_prod.price_cents * (v_row->>'quantity')::int));
            v_total := v_total + v_prod.price_cents * (v_row->>'quantity')::int;
        end if;
    end loop;

    return jsonb_build_object('shop_id', v_s.shop_id, 'lines', v_lines,
                              'basket_total_cents', v_total, 'address_text', v_s.address_text);
end $$;

-- العنوان: نص مكتوب، أو نقطة موقع من واتساب.
create or replace function public.wa_set_address(p_phone text, p_text text default null,
                                                p_lat double precision default null,
                                                p_lng double precision default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_text  text := nullif(btrim(coalesce(p_text, '')), '');
begin
    if v_text is null and (p_lat is null or p_lng is null) then
        raise exception 'NO_ADDRESS';
    end if;

    update public.whatsapp_sessions
       set address_text = coalesce(v_text, address_text),
           lat = coalesce(p_lat, lat),
           lng = coalesce(p_lng, lng),
           step = 'confirm',
           updated_at = now()
     where wa_phone = v_phone;

    return jsonb_build_object('address_text', v_text, 'lat', p_lat, 'lng', p_lng);
end $$;

-- تأكيد الأوردر: نفس دالة التطبيق، والحساب بيتصرف كأنه هو.
create or replace function public.wa_confirm(p_phone text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_s     public.whatsapp_sessions;
    v_shop  public.shops;
    v_order public.orders;
    v_lat   double precision;
    v_lng   double precision;
begin
    select * into v_s from public.whatsapp_sessions where wa_phone = v_phone;
    if v_s.wa_phone is null then raise exception 'NO_SESSION'; end if;
    if jsonb_array_length(v_s.cart) = 0 then raise exception 'EMPTY_CART'; end if;
    if v_s.shop_id is null then raise exception 'NO_SHOP'; end if;

    select * into v_shop from public.shops where id = v_s.shop_id;

    -- العنوان المكتوب مالوش نقطة، فالنقطة بتبقى على المحل والكلام المكتوب بيروح للمندوب.
    v_lat := coalesce(v_s.lat, v_shop.lat);
    v_lng := coalesce(v_s.lng, v_shop.lng);

    perform set_config('request.jwt.claims',
        jsonb_build_object('sub', v_s.profile_id, 'role', 'authenticated')::text, true);

    select * into v_order from public.place_order(
        array[v_s.shop_id],
        v_s.cart,
        coalesce(v_s.address_text, 'موقع على واتساب'),
        v_lat,
        v_lng,
        case when v_s.address_text is not null and v_s.lat is null
             then 'عنوان مكتوب على واتساب: ' || v_s.address_text else 'أوردر من واتساب' end,
        'cash');

    update public.orders set source = 'whatsapp' where id = v_order.id;

    update public.whatsapp_sessions
       set cart = '[]'::jsonb, step = 'done', last_order_id = v_order.id, updated_at = now()
     where wa_phone = v_phone;

    return jsonb_build_object('order_id', v_order.id, 'code', v_order.code,
                              'total_cents', v_order.total_cents, 'status', v_order.status);
end $$;

-- "الأوردر فين": آخر أوردر للحساب وحالته.
create or replace function public.wa_status(p_phone text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_uid   uuid;
    v_o     public.orders;
    v_name  text;
begin
    select profile_id into v_uid from public.whatsapp_sessions where wa_phone = v_phone;
    if v_uid is null then return jsonb_build_object('found', false); end if;

    select * into v_o from public.orders
     where customer_id = v_uid order by created_at desc limit 1;
    if v_o.id is null then return jsonb_build_object('found', false); end if;

    select full_name into v_name from public.profiles where id = v_o.courier_id;

    return jsonb_build_object('found', true, 'code', v_o.code, 'status', v_o.status,
                              'total_cents', v_o.total_cents, 'courier_name', v_name,
                              'delivered_at', v_o.delivered_at);
end $$;

-- رجوع للمنيو من أي مكان.
create or replace function public.wa_reset(p_phone text)
returns void language sql security definer set search_path = public as $$
    update public.whatsapp_sessions
       set step = 'menu', cart = '[]'::jsonb, shop_id = null, updated_at = now()
     where wa_phone = public.normalize_phone(p_phone);
$$;

revoke all on function public._wa_ensure_account(text, text) from public;
revoke all on function public.wa_session(text, text) from public;
revoke all on function public.wa_shops() from public;
revoke all on function public.wa_shop_menu(uuid) from public;
revoke all on function public.wa_add_item(text, uuid, integer) from public;
revoke all on function public.wa_cart(text) from public;
revoke all on function public.wa_set_address(text, text, double precision, double precision) from public;
revoke all on function public.wa_confirm(text) from public;
revoke all on function public.wa_status(text) from public;
revoke all on function public.wa_reset(text) from public;

grant execute on function public.wa_session(text, text) to service_role;
grant execute on function public.wa_shops() to service_role;
grant execute on function public.wa_shop_menu(uuid) to service_role;
grant execute on function public.wa_add_item(text, uuid, integer) to service_role;
grant execute on function public.wa_cart(text) to service_role;
grant execute on function public.wa_set_address(text, text, double precision, double precision) to service_role;
grant execute on function public.wa_confirm(text) to service_role;
grant execute on function public.wa_status(text) to service_role;
grant execute on function public.wa_reset(text) to service_role;

notify pgrst, 'reload schema';
