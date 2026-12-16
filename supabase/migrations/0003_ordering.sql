-- ============================================================
-- 0003_ordering — المحل والكاتالوج والسلة ووضع الأوردر
-- بيتلزق في Supabase SQL Editor مرة واحدة. آمن لو اتلزق تاني.
--
-- اللي بيدخل هنا:
--   ١. محل بيسجّل نفسه (create_my_shop) — من غير ما يفتح باب insert مفتوح.
--   ٢. تسعير التوصيل من السيرفر بس (quote_order للعرض، place_order للتنفيذ).
--   ٣. place_order: الطريقة الوحيدة اللي الأوردر بيتعمل بيها.
--   ٤. تصليح التقدّم التلقائي للأوردر لما محل يتشال من السلة.
--   ٥. باكت التخزين shop-media لصور المحلات والأصناف.
-- ============================================================

-- ---------- ٠. أدوات صغيرة ----------

-- تحويل آمن لـuuid (بيرجع null بدل ما يرمي)
create or replace function public.try_uuid(p_text text)
returns uuid language plpgsql immutable
as $$
begin
    return p_text::uuid;
exception when others then
    return null;
end $$;

-- updated_at بيتظبط لوحده على المحلات والأصناف
create or replace function public.touch_updated_at()
returns trigger language plpgsql
as $$
begin
    new.updated_at := now();
    return new;
end $$;

drop trigger if exists shops_touch on public.shops;
create trigger shops_touch before update on public.shops
    for each row execute function public.touch_updated_at();

drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
    for each row execute function public.touch_updated_at();

-- ============================================================
-- ١. المحل بيسجّل نفسه
-- ============================================================
-- صاحب المحل بيدخل بياناته مرة واحدة، وبقى عضو owner في shop_members.
-- المحل لازم يكون جوه زون شغال، والحساب الواحد ليه محل واحد.
create or replace function public.create_my_shop(
    p_name          text,
    p_address_text  text,
    p_lat           double precision,
    p_lng           double precision,
    p_phone         text default null,
    p_prep_minutes  integer default 15,
    p_wallet_number text default null,
    p_external_url  text default null,
    p_logo_url      text default null)
returns public.shops
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_me    uuid := auth.uid();
    v_zone  public.zones;
    v_shop  public.shops;
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if public.my_role() not in ('shop', 'ops') then raise exception 'ONLY_SHOPS_CAN_OPEN'; end if;
    if p_name is null or length(btrim(p_name)) < 2 then raise exception 'NAME_REQUIRED'; end if;
    if p_address_text is null or length(btrim(p_address_text)) < 5 then raise exception 'ADDRESS_REQUIRED'; end if;
    if p_lat is null or p_lng is null then raise exception 'LOCATION_REQUIRED'; end if;
    if exists (select 1 from public.shop_members where profile_id = v_me) then
        raise exception 'ALREADY_HAS_SHOP';
    end if;

    select z.* into v_zone
      from public.zones z
     where z.is_active
       and public.point_in_zone(z.id, p_lat, p_lng)
     order by z.created_at
     limit 1;
    if not found then raise exception 'OUTSIDE_ZONE'; end if;

    insert into public.shops (zone_id, name, logo_url, phone, address_text, lat, lng,
                              prep_minutes, wallet_number, external_url)
    values (v_zone.id,
            btrim(p_name),
            nullif(btrim(coalesce(p_logo_url, '')), ''),
            nullif(btrim(coalesce(p_phone, '')), ''),
            btrim(p_address_text),
            p_lat, p_lng,
            least(greatest(coalesce(p_prep_minutes, 15), 0), 240),
            nullif(btrim(coalesce(p_wallet_number, '')), ''),
            nullif(btrim(coalesce(p_external_url, '')), ''))
    returning * into v_shop;

    insert into public.shop_members (shop_id, profile_id, is_owner)
    values (v_shop.id, v_me, true);

    return v_shop;
end $$;

revoke all on function public.create_my_shop(text, text, double precision, double precision, text, integer, text, text, text) from public;
grant execute on function public.create_my_shop(text, text, double precision, double precision, text, integer, text, text, text) to authenticated;

-- ============================================================
-- ٢. تسعير السلة — السيرفر بس اللي بيحسب
-- ============================================================
-- _order_quote: الحسبة الوحيدة. quote_order بتعرضها، place_order بتنفّذها.
-- بترجع jsonb فيه المحلات وأصنافها، المسافة، الكيلومترات المحسوبة، والسعر.
-- الأصناف بتيجي من products في الداتابيز، مش من الموبايل: السعر مش بيتاخد من العميل.
create or replace function public._order_quote(
    p_shop_ids uuid[],
    p_lat      double precision,
    p_lng      double precision,
    p_items    jsonb default '[]'::jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_zone      public.zones;
    v_n         integer;
    v_distinct  integer;
    v_shop      record;
    v_item      jsonb;
    v_prod      public.products;
    v_qty       integer;
    v_by_shop   jsonb := '{}'::jsonb;
    v_items     jsonb;
    v_sub       integer;
    v_basket    integer := 0;
    v_shops     jsonb := '[]'::jsonb;
    v_km        numeric := 0;
    v_prev_lat  double precision;
    v_prev_lng  double precision;
    v_charge    integer;
    v_fee       integer;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if p_lat is null or p_lng is null then raise exception 'ADDRESS_REQUIRED'; end if;

    v_n := coalesce(array_length(p_shop_ids, 1), 0);
    if v_n = 0 then raise exception 'NO_SHOPS'; end if;
    select count(distinct x) into v_distinct from unnest(p_shop_ids) as x;
    if v_distinct <> v_n then raise exception 'DUPLICATE_SHOP'; end if;

    -- الزون من أول محل في السلة
    select z.* into v_zone
      from public.shops s join public.zones z on z.id = s.zone_id
     where s.id = p_shop_ids[1];
    if not found then raise exception 'SHOP_NOT_FOUND'; end if;
    if not v_zone.is_active then raise exception 'ZONE_CLOSED'; end if;
    if v_n > v_zone.max_shops_per_order then
        raise exception 'TOO_MANY_SHOPS_%', v_zone.max_shops_per_order;
    end if;
    if not public.point_in_zone(v_zone.id, p_lat, p_lng) then raise exception 'OUTSIDE_ZONE'; end if;

    -- الأصناف: السعر والاسم من products
    for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
        if nullif(btrim(coalesce(v_item ->> 'product_id', '')), '') is null then
            raise exception 'BAD_ITEM';
        end if;
        select * into v_prod from public.products where id = public.try_uuid(v_item ->> 'product_id');
        if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
        if not (v_prod.shop_id = any(p_shop_ids)) then raise exception 'PRODUCT_NOT_IN_BASKET'; end if;
        if v_prod.is_available is not true then raise exception 'PRODUCT_UNAVAILABLE_%', v_prod.name; end if;

        v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
        if v_qty < 1 or v_qty > 99 then raise exception 'BAD_QUANTITY'; end if;

        v_by_shop := jsonb_set(
            v_by_shop,
            array[v_prod.shop_id::text],
            coalesce(v_by_shop -> v_prod.shop_id::text, '[]'::jsonb) || jsonb_build_array(
                jsonb_build_object(
                    'product_id', v_prod.id,
                    'name', v_prod.name,
                    'unit_price_cents', v_prod.price_cents,
                    'quantity', v_qty,
                    'line_total_cents', v_prod.price_cents * v_qty,
                    'note', nullif(btrim(coalesce(v_item ->> 'note', '')), '')
                )
            ),
            true);
    end loop;

    -- المحلات بالترتيب اللي جاي بيه، والمسافة على طول الطريق
    for v_shop in
        select s.id, s.name, s.logo_url, s.prep_minutes, s.wallet_number, s.is_open,
               s.zone_id, s.lat, s.lng, t.ord
          from unnest(p_shop_ids) with ordinality as t(id, ord)
          join public.shops s on s.id = t.id
         order by t.ord
    loop
        if v_shop.zone_id <> v_zone.id then raise exception 'SHOP_OUTSIDE_ZONE'; end if;
        if not public.point_in_zone(v_zone.id, v_shop.lat, v_shop.lng) then
            raise exception 'SHOP_OUTSIDE_ZONE';
        end if;
        if v_shop.is_open is not true then raise exception 'SHOP_CLOSED_%', v_shop.name; end if;

        if v_prev_lat is not null then
            v_km := v_km + public.haversine_km(v_prev_lat, v_prev_lng, v_shop.lat, v_shop.lng);
        end if;
        v_prev_lat := v_shop.lat;
        v_prev_lng := v_shop.lng;

        v_items := coalesce(v_by_shop -> v_shop.id::text, '[]'::jsonb);
        select coalesce(sum((l ->> 'line_total_cents')::integer), 0)
          into v_sub
          from jsonb_array_elements(v_items) l;
        v_basket := v_basket + v_sub;

        v_shops := v_shops || jsonb_build_array(jsonb_build_object(
            'shop_id', v_shop.id,
            'position', v_shop.ord,
            'name', v_shop.name,
            'logo_url', v_shop.logo_url,
            'prep_minutes', v_shop.prep_minutes,
            'wallet_number', v_shop.wallet_number,
            'subtotal_cents', v_sub,
            'items', v_items));
    end loop;

    if jsonb_array_length(v_shops) <> v_n then raise exception 'SHOP_NOT_FOUND'; end if;

    -- آخر محل ← عنوان العميل
    v_km := v_km + public.haversine_km(v_prev_lat, v_prev_lng, p_lat, p_lng);
    v_km := round(v_km, 2);

    if v_km > v_zone.max_route_km then raise exception 'ROUTE_TOO_LONG'; end if;

    v_charge := public.chargeable_km(v_zone.id, v_km);
    v_fee    := public.delivery_fee_cents(v_zone.id, v_km);

    return jsonb_build_object(
        'zone_id', v_zone.id,
        'zone_name', v_zone.name,
        'shops', v_shops,
        'shops_count', v_n,
        'max_shops_per_order', v_zone.max_shops_per_order,
        'max_cash_basket_cents', v_zone.max_cash_basket_cents,
        'straight_km', v_km,
        'max_route_km', v_zone.max_route_km,
        'chargeable_km', v_charge,
        'delivery_fee_cents', v_fee,
        'basket_total_cents', v_basket,
        'total_cents', v_basket + v_fee,
        'fee_rule', jsonb_build_object(
            'base_fee_cents', v_zone.base_fee_cents,
            'per_km_cents', v_zone.per_km_cents,
            'min_fee_cents', v_zone.min_fee_cents,
            'road_factor', v_zone.road_factor,
            'chargeable_km', v_charge,
            'straight_km', v_km));
end $$;

revoke all on function public._order_quote(uuid[], double precision, double precision, jsonb) from public;

-- quote_order: نفس الحسبة، بس بترجع خطأ مفهوم بدل ما ترمي، عشان السلة تعرض السعر
create or replace function public.quote_order(
    p_shop_ids uuid[],
    p_lat      double precision,
    p_lng      double precision,
    p_items    jsonb default '[]'::jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_quote jsonb;
begin
    begin
        v_quote := public._order_quote(p_shop_ids, p_lat, p_lng, p_items);
    exception when others then
        return jsonb_build_object('ok', false, 'error', sqlerrm);
    end;
    return v_quote || jsonb_build_object('ok', true);
end $$;

revoke all on function public.quote_order(uuid[], double precision, double precision, jsonb) from public;
grant execute on function public.quote_order(uuid[], double precision, double precision, jsonb) to authenticated;

-- ============================================================
-- ٣. place_order — الطريقة الوحيدة لإنشاء أوردر
-- ============================================================
-- العميل بيبعت: المحلات بالترتيب، الأصناف (id وكمية وبس)، العنوان، وطريقة الدفع.
-- السيرفر بيحدد: أسعار الأصناف، مجموع السلة، المسافة، سعر التوصيل، كود الأوردر،
-- وأي حاجة تانية في orders. مفيش رقم جاي من الموبايل بيتكتب في الأوردر.
create or replace function public.place_order(
    p_shop_ids     uuid[],
    p_items        jsonb,
    p_address_text text,
    p_lat          double precision,
    p_lng          double precision,
    p_notes        text default null,
    p_payment_mode text default 'cash')
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_me       uuid := auth.uid();
    v_quote    jsonb;
    v_zone     public.zones;
    v_shop     jsonb;
    v_os_id    uuid;
    v_order    public.orders;
    v_code     text;
    v_tries    integer := 0;
    v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_basket   integer;
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if public.my_role() <> 'customer' then raise exception 'ONLY_CUSTOMERS_CAN_ORDER'; end if;
    if p_payment_mode is null or p_payment_mode not in ('cash', 'wallet') then
        raise exception 'BAD_PAYMENT_MODE';
    end if;
    if p_address_text is null or length(btrim(p_address_text)) < 5 then
        raise exception 'ADDRESS_REQUIRED';
    end if;
    if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'EMPTY_BASKET'; end if;

    v_quote := public._order_quote(p_shop_ids, p_lat, p_lng, p_items);

    -- كل محل في السلة لازم يكون فيه صنف واحد على الأقل
    if exists (
        select 1 from jsonb_array_elements(v_quote -> 'shops') s
         where jsonb_array_length(s -> 'items') = 0) then
        raise exception 'SHOP_WITHOUT_ITEMS';
    end if;

    v_basket := (v_quote ->> 'basket_total_cents')::integer;
    select * into v_zone from public.zones where id = (v_quote ->> 'zone_id')::uuid;
    if p_payment_mode = 'cash' and v_basket > v_zone.max_cash_basket_cents then
        raise exception 'BASKET_TOO_LARGE_FOR_CASH';
    end if;

    -- كود الأوردر: ٤ حروف/أرقام من غير المتشابهات
    loop
        select string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::integer, 1), '')
          into v_code
          from generate_series(1, 4);
        begin
            insert into public.orders (
                code, customer_id, zone_id, status,
                delivery_address_text, delivery_lat, delivery_lng, delivery_notes,
                shops_count, straight_km, chargeable_km,
                delivery_fee_cents, basket_total_cents, fee_rule, payment_mode)
            values (
                v_code, v_me, v_zone.id, 'placed',
                btrim(p_address_text), p_lat, p_lng,
                nullif(btrim(coalesce(p_notes, '')), ''),
                (v_quote ->> 'shops_count')::integer,
                (v_quote ->> 'straight_km')::numeric,
                (v_quote ->> 'chargeable_km')::integer,
                (v_quote ->> 'delivery_fee_cents')::integer,
                v_basket,
                (v_quote -> 'fee_rule'),
                p_payment_mode)
            returning * into v_order;
            exit;
        exception when unique_violation then
            v_tries := v_tries + 1;
            if v_tries >= 12 then raise; end if;
        end;
    end loop;

    for v_shop in select * from jsonb_array_elements(v_quote -> 'shops') loop
        insert into public.order_shops (
            order_id, shop_id, position, subtotal_cents, status,
            payment_method, payment_status, wallet_number_snapshot)
        values (
            v_order.id,
            (v_shop ->> 'shop_id')::uuid,
            (v_shop ->> 'position')::integer,
            (v_shop ->> 'subtotal_cents')::integer,
            'pending',
            p_payment_mode,
            'unpaid',
            nullif(btrim(coalesce(v_shop ->> 'wallet_number', '')), ''))
        returning id into v_os_id;

        insert into public.order_items (order_id, order_shop_id, product_id, name,
                                        unit_price_cents, quantity, note)
        select v_order.id, v_os_id,
               (i ->> 'product_id')::uuid,
               i ->> 'name',
               (i ->> 'unit_price_cents')::integer,
               (i ->> 'quantity')::integer,
               nullif(btrim(coalesce(i ->> 'note', '')), '')
          from jsonb_array_elements(v_shop -> 'items') i;

        insert into public.payments (order_id, order_shop_id, method, status, amount_cents)
        values (v_order.id, v_os_id, p_payment_mode, 'unpaid',
                (v_shop ->> 'subtotal_cents')::integer);
    end loop;

    insert into public.order_events (order_id, actor_id, actor_role, event, to_state, note)
    values (v_order.id, v_me, 'customer', 'order_placed', 'placed',
            format('%s shops, %s km', (v_quote ->> 'shops_count'), (v_quote ->> 'straight_km')));

    return v_order;
end $$;

revoke all on function public.place_order(uuid[], jsonb, text, double precision, double precision, text, text) from public;
grant execute on function public.place_order(uuid[], jsonb, text, double precision, double precision, text, text) to authenticated;

-- ============================================================
-- ٤. التقدّم التلقائي للأوردر
-- ============================================================
-- order_transition هي الباب الوحيد لتغيير حالة الأوردر بإيد شخص.
-- الدالة دي هي نفس القاعدة بس بتتنفّذ لوحدها بعد أي حركة محل:
--   placed → confirmed لما كل المحلات تقبل
--   confirmed → ready لما كل المحلات تجهّز
-- بتتنفّذ حتى لو العميل هو اللي شال محل من السلة (dropped) — قبل كده كان
-- الأوردر بيفضل عالق في placed لو المحل اللي اتشال كان آخر محل مانع.
create or replace function public._order_advance(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_status   text;
    v_blocking integer;
    v_notready integer;
begin
    select status into v_status from public.orders where id = p_order_id for update;
    if not found then return; end if;

    if v_status = 'placed' then
        select count(*) into v_blocking from public.order_shops
         where order_id = p_order_id and status in ('pending', 'rejected');
        if v_blocking = 0 then
            update public.orders
               set status = 'confirmed', updated_at = now()
             where id = p_order_id and status = 'placed';
            insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
            values (p_order_id, auth.uid(), 'system', 'order_confirmed', 'placed', 'confirmed',
                    'auto: every shop accepted');
        end if;

    elsif v_status = 'confirmed' then
        select count(*) into v_notready from public.order_shops
         where order_id = p_order_id and status <> 'dropped' and status <> 'ready';
        if v_notready = 0 then
            update public.orders
               set status = 'ready', ready_at = now(), updated_at = now()
             where id = p_order_id and status = 'confirmed';
            insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
            values (p_order_id, auth.uid(), 'system', 'order_ready', 'confirmed', 'ready',
                    'auto: every shop ready');
        end if;
    end if;
end $$;

revoke all on function public._order_advance(uuid) from public;

-- نسخة order_shop_transition بنفس القواعد بالظبط، بس التقدّم التلقائي بقى
-- في _order_advance وبيلف على أي نقلة (بما فيها dropped).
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
        if v_shop.status not in ('accepted', 'preparing') then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        update public.order_shops set status = 'ready', ready_at = now()
         where id = p_order_shop_id;

    elsif p_target = 'rejected' then
        if v_shop.status not in ('pending', 'accepted', 'preparing') then
            raise exception 'BAD_FROM_%', v_shop.status;
        end if;
        if not (v_ops or v_member) then raise exception 'NOT_ALLOWED'; end if;
        if p_note is null or length(btrim(p_note)) = 0 then raise exception 'REASON_REQUIRED'; end if;
        update public.order_shops set status = 'rejected', reject_reason = p_note
         where id = p_order_shop_id;

    elsif p_target = 'dropped' then
        if v_shop.status in ('rejected', 'dropped') then raise exception 'BAD_FROM_%', v_shop.status; end if;
        if v_shop.picked_up_at is not null then raise exception 'ALREADY_PICKED_UP'; end if;
        if not (v_ops or v_customer) then raise exception 'NOT_ALLOWED'; end if;
        if v_order.status not in ('placed', 'confirmed', 'ready', 'assigned') then
            raise exception 'ORDER_TOO_LATE_%', v_order.status;
        end if;
        update public.order_shops set status = 'dropped' where id = p_order_shop_id;

    else
        raise exception 'UNKNOWN_TARGET_%', p_target;
    end if;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state, note)
    values (v_order.id, p_order_shop_id, auth.uid(), v_role, 'shop_' || p_target, v_shop.status, p_target, p_note);

    perform public._order_advance(v_order.id);

    select * into v_shop from public.order_shops where id = p_order_shop_id;
    return v_shop;
end $$;

-- ============================================================
-- ٥. صور المحلات والأصناف — باكت shop-media
-- ============================================================
-- الحد ٥ ميجا للصورة: صورة موبايل مضغوطة بتدخل تحت ميجا، والحد بيحمي
-- مساحة الـ١ جيجا اللي في الخطة المجانية.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-media', 'shop-media', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
    set public = true,
        file_size_limit = 5242880,
        allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- أي حد يقدر يقرأ الصور (الباكت public)، والكتابة لأعضاء المحل بس،
-- والمسار بيبدأ بـ<shop_id>/ — يعني محل مش بيكتب في فولدر محل تاني.
drop policy if exists shop_media_read on storage.objects;
create policy shop_media_read on storage.objects for select
    using (bucket_id = 'shop-media');

drop policy if exists shop_media_insert on storage.objects;
create policy shop_media_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'shop-media'
                and (public.is_ops()
                     or public.is_shop_member(public.try_uuid((storage.foldername(name))[1]))));

drop policy if exists shop_media_update on storage.objects;
create policy shop_media_update on storage.objects for update to authenticated
    using (bucket_id = 'shop-media'
           and (public.is_ops()
                or public.is_shop_member(public.try_uuid((storage.foldername(name))[1]))))
    with check (bucket_id = 'shop-media'
                and (public.is_ops()
                     or public.is_shop_member(public.try_uuid((storage.foldername(name))[1]))));

drop policy if exists shop_media_delete on storage.objects;
create policy shop_media_delete on storage.objects for delete to authenticated
    using (bucket_id = 'shop-media'
           and (public.is_ops()
                or public.is_shop_member(public.try_uuid((storage.foldername(name))[1]))));

notify pgrst, 'reload schema';
