-- 0175: قفل عنوان مطبخ البيت فعلاً. الترتيب هنا هو الإصلاح، مش تفصيلة.
--
-- 0174 نقل العنوان والنقطة لجدول shop_private ومقفل عليه. الملف ده بيعمل
-- التبديل: الدوال اللي كانت بتقرا العنوان من صف المحل بقت تقرا من الجدول
-- الخاص الأول، وبعدين صف المحل بتاع مطبخ البيت بيفضل فيه اسم المنطقة بدل
-- الشارع، والتليفون بيتشال. وآخر حاجة: العميل ما يقدرش يقرا النقطة (lat/lng)
-- من صف المحل خالص.
--
-- ليه الترتيب مهم: تمانية دوال حيّة بتقرا shops.address_text (مقروءة من
-- pg_proc: courier_basket و courier_basket_old و ops_order_detail و
-- ops_review_queue و ops_shops و wa_cart و wa_confirm و wa_session). لو
-- العنوان اتشال من الصف قبل تعديلهم، المندوب والإدارة هياخدوا اسم المنطقة
-- بدل عنوان الاستلام، والتسريب يتقفل والتوصيل يتكسر في نفس اللحظة.
--
-- كل تعديل دالة تحت بياخد النسخة الحيّة نفسها من pg_proc وبيغيّر التعبير
-- الواحد اللي بيقرا العنوان: بقى coalesce(shop_private, الصف). يعني قبل
-- مسح الصف النتيجة زي ما هي بالحرف، وبعده بتيجي القيمة الحقيقية.
--
-- المطاعم ما بتتأثرش: عنوانها بيفضل في صفها زي ما هو، والعميل بيشوفه.
-- اللي بيتشال هو عنوان مطبخ البيت والتليفون، والنقطة للعميل في الحالتين.


-- courier_basket_old: 4 قراءة اتحولت على الجدول الخاص.
CREATE OR REPLACE FUNCTION public.courier_basket_old(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_order public.orders;
    v_mine  boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    v_mine := coalesce(v_order.courier_id = auth.uid(), false);
    if not v_mine and v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_AVAILABLE';
    end if;

    return jsonb_build_object(
        'order_id', v_order.id,
        'code', v_order.code,
        'status', v_order.status,
        'kind', v_order.kind,
        'mine', v_mine,
        'shops_count', v_order.shops_count,
        'straight_km', v_order.straight_km,
        'chargeable_km', v_order.chargeable_km,
        'delivery_fee_cents', v_order.delivery_fee_cents,
        'addon_cents', coalesce((v_order.fee_rule ->> 'addon_cents')::integer, 0),
        'basket_total_cents', v_order.basket_total_cents,
        'total_cents', v_order.total_cents,
        'payment_mode', v_order.payment_mode,
        'parcel_description', v_order.parcel_description,
        'parcel_photo_path', v_order.parcel_photo_path,
        'parcel_confirmed_at', v_order.parcel_confirmed_at,
        'cash_basket_cents', case when v_order.payment_mode = 'cash'
                                  then v_order.basket_total_cents else 0 end,
        'ready_at', v_order.ready_at,
        'assigned_at', v_order.assigned_at,
        'dropoff', jsonb_build_object(
            'address', v_order.delivery_address_text,
            'lat', v_order.delivery_lat,
            'lng', v_order.delivery_lng,
            'notes', v_order.delivery_notes),
        'shops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_shop_id', os.id,
                       'shop_id', s.id,
                       'position', os.position,
                       'name', coalesce(s.name, os.adhoc_shop_name),
                       'address', coalesce(coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = s.id), s.address_text), os.adhoc_shop_address),
                       'phone', coalesce(coalesce((select sp.phone from public.shop_private sp where sp.shop_id = s.id), s.phone), os.adhoc_shop_phone),
                       'lat', coalesce(coalesce((select sp.lat from public.shop_private sp where sp.shop_id = s.id), s.lat), os.adhoc_shop_lat),
                       'lng', coalesce(coalesce((select sp.lng from public.shop_private sp where sp.shop_id = s.id), s.lng), os.adhoc_shop_lng),
                       'status', os.status,
                       'subtotal_cents', os.subtotal_cents,
                       'payment_method', os.payment_method,
                       'payment_status', os.payment_status,
                       'wallet_number', os.wallet_number_snapshot,
                       'picked_up_at', os.picked_up_at,
                       'items', coalesce((
                           select jsonb_agg(jsonb_build_object(
                                      'name', oi.name,
                                      'quantity', oi.quantity,
                                      'line_total_cents', oi.line_total_cents,
                                      'note', oi.note) order by oi.created_at)
                             from public.order_items oi
                            where oi.order_shop_id = os.id), '[]'::jsonb))
                   order by os.position)
              from public.order_shops os
              left join public.shops s on s.id = os.shop_id
             where os.order_id = v_order.id
               and os.status not in ('dropped', 'rejected')), '[]'::jsonb),
        -- الوقفات اللي خرجت من السلة بعد ما المندوب مسكها: بترجع بالاسم والسبب
        -- عشان الكارت يقدر يقول «مطعم كذا شال نفسه» بدل ما تختفي في صمت.
        'dropped_stops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_shop_id', os.id,
                       'shop_id', s.id,
                       'name', coalesce(s.name, os.adhoc_shop_name),
                       'status', os.status,
                       'reason', os.reject_reason,
                       'at', coalesce(os.closed_at, os.created_at)) order by os.position)
              from public.order_shops os
              left join public.shops s on s.id = os.shop_id
             where os.order_id = v_order.id
               and os.status in ('dropped', 'rejected')), '[]'::jsonb));
end $function$;

-- ops_order_detail: 1 قراءة اتحولت على الجدول الخاص.
CREATE OR REPLACE FUNCTION public.ops_order_detail(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v jsonb;
begin
    perform public._ops_guard();
    select jsonb_build_object(
        'order', to_jsonb(o),
        'customer', (select to_jsonb(p) from public.profiles p where p.id = o.customer_id),
        'courier', (select to_jsonb(p) from public.profiles p where p.id = o.courier_id),
        'shops', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', os.id, 'shop_id', os.shop_id, 'position', os.position,
                    'name', coalesce(s.name, os.adhoc_shop_name), 'address', coalesce(coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = s.id), s.address_text), os.adhoc_shop_address),
                    'status', os.status, 'payment_method', os.payment_method, 'payment_status', os.payment_status,
                    'subtotal_cents', os.subtotal_cents, 'accepted_at', os.accepted_at,
                    'ready_at', os.ready_at, 'picked_up_at', os.picked_up_at, 'closed_at', os.closed_at)
                    order by os.position)
                  from public.order_shops os left join public.shops s on s.id = os.shop_id
                 where os.order_id = o.id), '[]'::jsonb),
        'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at) from public.order_items i where i.order_id = o.id), '[]'::jsonb),
        'bill', (select b.snapshot from public.order_bills b where b.order_id = o.id),
        'ledger', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at) from public.cash_ledger l where l.order_id = o.id), '[]'::jsonb),
        'payments', coalesce((select jsonb_agg(to_jsonb(pm) order by pm.created_at) from public.payments pm where pm.order_id = o.id), '[]'::jsonb),
        'chat', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', m.id, 'author_role', m.author_role, 'author_name', pr.full_name,
                    'body', m.body, 'image_path', m.image_path, 'created_at', m.created_at) order by m.created_at)
                  from public.order_proof_messages m left join public.profiles pr on pr.id = m.author_id
                 where m.order_id = o.id), '[]'::jsonb),
        'timeline', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', e.id, 'event', e.event, 'from_state', e.from_state, 'to_state', e.to_state,
                    'actor_role', e.actor_role, 'actor_name', pr.full_name, 'note', e.note, 'created_at', e.created_at) order by e.created_at)
                  from public.order_events e left join public.profiles pr on pr.id = e.actor_id
                 where e.order_id = o.id), '[]'::jsonb)
    ) into v
      from public.orders o where o.id = p_order_id;
    if v is null then raise exception 'ORDER_NOT_FOUND'; end if;
    return v;
end $function$;

-- ops_review_queue: 2 قراءة اتحولت على الجدول الخاص.
CREATE OR REPLACE FUNCTION public.ops_review_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    v_result jsonb;
begin
    if not public.is_ops() then
        raise exception 'NOT_OPS';
    end if;

    select jsonb_build_object(
        'shops', coalesce((
            select jsonb_agg(row_to_json(x) order by x.created_at)
            from (
                select s.id, s.name, s.category, s.review_status, s.review_note, s.created_at,
                       coalesce((select sp.phone from public.shop_private sp where sp.shop_id = s.id), s.phone) as phone, coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = s.id), s.address_text) as address_text, s.wallet_number,
                       p.id as profile_id, p.full_name, p.phone as owner_phone, p.number_confirmed,
                       p.number_proven_by, p.number_confirmed_at,
                       cb.full_name as confirmed_by_name,
                       public._required_documents(p.id) as required,
                       (select coalesce(jsonb_agg(jsonb_build_object(
                                   'id', d.id, 'kind', d.kind, 'status', d.review_status,
                                   'path', d.storage_path, 'note', d.review_note,
                                   'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.shops s
                  join public.shop_members m on m.shop_id = s.id
                  join public.profiles p on p.id = m.profile_id
                  left join public.profiles cb on cb.id = p.number_confirmed_by
                 where s.review_status <> 'approved'
                    or exists (select 1 from public.documents d
                                where d.profile_id = p.id
                                  and d.review_status = 'pending'
                                  and d.storage_path <> 'declined')
            ) x
        ), '[]'::jsonb),
        'couriers', coalesce((
            select jsonb_agg(row_to_json(y) order by y.created_at)
            from (
                select c.profile_id, c.vehicle_type, c.vehicle_model, c.plate_number, c.review_status, c.review_note, c.created_at,
                       p.full_name, p.phone as owner_phone, p.number_confirmed,
                       p.number_proven_by, p.number_confirmed_at,
                       cb.full_name as confirmed_by_name,
                       public._required_documents(p.id) as required,
                       (select coalesce(jsonb_agg(jsonb_build_object(
                                   'id', d.id, 'kind', d.kind, 'status', d.review_status,
                                   'path', d.storage_path, 'note', d.review_note,
                                   'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.couriers c
                  join public.profiles p on p.id = c.profile_id
                  left join public.profiles cb on cb.id = p.number_confirmed_by
                 where c.review_status <> 'approved'
                    or exists (select 1 from public.documents d
                                where d.profile_id = p.id
                                  and d.review_status = 'pending'
                                  and d.storage_path <> 'declined')
            ) y
        ), '[]'::jsonb),
        'resets', coalesce((
            select jsonb_agg(row_to_json(g) order by g.latest desc)
            from (
                select phone, count(*) as count, max(created_at) as latest, max(note) as note
                  from public.password_reset_requests
                 where status = 'open'
                 group by phone
            ) g
        ), '[]'::jsonb)
    ) into v_result;

    return v_result;
end;
$function$;

-- ops_shops: 3 قراءة اتحولت على الجدول الخاص.
CREATE OR REPLACE FUNCTION public.ops_shops(p_search text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, name text, category text, is_open boolean, phone text, address_text text, review_status text, rating_avg numeric, rating_count integer, orders_count integer, products_count integer, members_count integer, created_at timestamp with time zone, open_changed_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
    perform public._ops_guard();
    return query
    select s.id, s.name, s.category, s.is_open, coalesce((select sp.phone from public.shop_private sp where sp.shop_id = s.id), s.phone), coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = s.id), s.address_text),
           s.review_status,
           coalesce((select round(avg(r.stars)::numeric, 2) from public.shop_ratings r where r.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.shop_ratings r where r.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.order_shops os where os.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.products p where p.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.shop_members m where m.shop_id = s.id), 0),
           s.created_at,
           s.open_changed_at
      from public.shops s
     where (p_search is null or p_search = '' or s.name ilike '%' || p_search || '%' or coalesce((select sp.phone from public.shop_private sp where sp.shop_id = s.id), s.phone) ilike '%' || p_search || '%')
     order by s.created_at desc;
end $function$;

-- wa_cart: 1 قراءة اتحولت على الجدول الخاص.
CREATE OR REPLACE FUNCTION public.wa_cart(p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                              'basket_total_cents', v_total, 'address_text', coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = v_s.id), v_s.address_text));
end $function$;

-- wa_confirm: 8 قراءة اتحولت على الجدول الخاص.
CREATE OR REPLACE FUNCTION public.wa_confirm(p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    v_lat := coalesce(coalesce((select sp.lat from public.shop_private sp where sp.shop_id = v_s.id), v_s.lat), coalesce((select sp.lat from public.shop_private sp where sp.shop_id = v_shop.id), v_shop.lat));
    v_lng := coalesce(coalesce((select sp.lng from public.shop_private sp where sp.shop_id = v_s.id), v_s.lng), coalesce((select sp.lng from public.shop_private sp where sp.shop_id = v_shop.id), v_shop.lng));

    perform set_config('request.jwt.claims',
        jsonb_build_object('sub', v_s.profile_id, 'role', 'authenticated')::text, true);

    select * into v_order from public.place_order(
        array[v_s.shop_id],
        v_s.cart,
        coalesce(coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = v_s.id), v_s.address_text), 'موقع على واتساب'),
        v_lat,
        v_lng,
        case when coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = v_s.id), v_s.address_text) is not null and coalesce((select sp.lat from public.shop_private sp where sp.shop_id = v_s.id), v_s.lat) is null
             then 'عنوان مكتوب على واتساب: ' || coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = v_s.id), v_s.address_text) else 'أوردر من واتساب' end,
        'cash',
        'wa-' || v_s.profile_id::text);

    update public.orders set source = 'whatsapp' where id = v_order.id;

    update public.whatsapp_sessions
       set cart = '[]'::jsonb, step = 'done', last_order_id = v_order.id, updated_at = now()
     where wa_phone = v_phone;

    return jsonb_build_object('order_id', v_order.id, 'code', v_order.code,
                              'total_cents', v_order.total_cents, 'status', v_order.status);
end $function$;

-- wa_session: 3 قراءة اتحولت على الجدول الخاص.
CREATE OR REPLACE FUNCTION public.wa_session(p_phone text, p_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        'address_text', coalesce((select sp.address_text from public.shop_private sp where sp.shop_id = v_s.id), v_s.address_text),
        'has_location', (coalesce((select sp.lat from public.shop_private sp where sp.shop_id = v_s.id), v_s.lat) is not null and coalesce((select sp.lng from public.shop_private sp where sp.shop_id = v_s.id), v_s.lng) is not null)
    );
end $function$;

-- مالك المحل بيقرا عنوانه ونقطته من هنا، بعد ما العميل ما بقاش يقدر يقراهم
-- من صف المحل. بيرجع محلاته هو بس.
create or replace function public.my_shop_private()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'shop_id', s.id,
           'address_text', coalesce(p.address_text, s.address_text),
           'lat', coalesce(p.lat, s.lat),
           'lng', coalesce(p.lng, s.lng),
           'phone', coalesce(p.phone, s.phone)
         ) order by s.created_at), '[]'::jsonb)
  from public.shops s
  left join public.shop_private p on p.shop_id = s.id
  where exists (
    select 1 from public.shop_members m
    where m.shop_id = s.id and m.profile_id = auth.uid()
  );
$function$;

-- الدوال بتاخد execute للـpublic افتراضي، فrevoke من anon لوحده مش بيقفلها.
revoke all on function public.my_shop_private() from public, anon;
grant execute on function public.my_shop_private() to authenticated;

-- مطبخ البيت: الصف المقروء لأي حساب مسجل بيقول المنطقة، مش الشارع، ومن غير
-- تليفون. العنوان الحقيقي في shop_private ومقروء للمشرفين ولمين في المحل.
update public.shops s
set address_text = coalesce(
      (select z.display_name from public.zones z where z.id = s.zone_id),
      'منطقة التوصيل'
    ),
    phone = null
where s.seller_kind = 'home_kitchen';

-- النقطة: العميل ما يقراهاش من صف المحل خالص. الدوال security definer زي ما
-- هي (بتشتغل بصلاحية المالك)، وشاشات المحل بقت بتقرا من my_shop_private().
-- سحب عمودين بس مش كفاية: طالما فيه grant select على الجدول كله، الـrevoke
-- على عمود بيبقى من غير أثر. فبنسحب select على الجدول، وبعدين نمنح كل الأعمدة
-- ما عدا lat و lng. نفس الدرس اللي طلع في 0173 مع qty_sold.
revoke select on public.shops from anon;
revoke select on public.shops from authenticated;
grant select (id, zone_id, name, logo_url, phone, address_text, prep_minutes, is_open,
              wallet_number, external_url, created_at, updated_at, category, review_status,
              review_note, details_at, submitted_at, open_changed_at, seller_kind)
  on public.shops to authenticated;

-- القراءة بعد التطبيق:
--   1. select s.name, s.seller_kind, s.address_text as public_address, s.phone as public_phone,
--             p.address_text as private_address
--      from public.shops s left join public.shop_private p on p.shop_id = s.id order by s.created_at;
--      المتوقع: مطبخ البيت = «المرج الجديدة» و null، والمطاعم زي ما هي.
--   2. الإثبات على الـAPI بحساب عميل عادي:
--      GET /rest/v1/shops?id=eq.<مطبخ>&select=name,address_text,phone,lat,lng
--      المتوقع: address_text = «المرج الجديدة»، phone = null، و lat/lng بيرجع 42501
--      (العمود نفسه مسحوب)، مش قيمة.
--   3. نفس الحساب على الجدول الخاص: GET /rest/v1/shop_private?select=address_text,lat,lng
--      المتوقع: [] — مفيش صف واحد.
--   4. عميل عنده أوردر حيّ من المطبخ: صف المحل بيقول المنطقة، والجدول الخاص فاضي،
--      ووظيفة المندوب اللي ماسك الأوردر بترجع العنوان الكامل.
--   5. حساب مش ماسك الأوردر بينده على دالة عنوان الاستلام: المتوقع رفض.
