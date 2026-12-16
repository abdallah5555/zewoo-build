-- ============================================================
-- ٠٠٥٣ — قراءة الأدمن: كل حاجة في لوحة واحدة
-- ============================================================
-- كل دالة هنا security definer وبتتحقق من الدور (is_ops) الأول،
-- بنفس طريقة ops_board الموجودة. مفيش أي كتابة هنا غير وقف المندوب.

create or replace function public._ops_guard()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if not public.is_ops() then raise exception 'NOT_ALLOWED'; end if;
end $$;

-- ---------- الأوردرات ----------
create or replace function public.ops_orders(p_status text default null, p_search text default null, p_limit integer default 200)
returns table (
    id uuid, code text, status text, kind text,
    customer_name text, customer_phone text,
    courier_name text, courier_phone text,
    shops text, items_count integer,
    basket_total_cents integer, delivery_fee_cents integer, total_cents integer,
    payment_mode text, needs_help boolean,
    created_at timestamptz, delivered_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    return query
    select o.id, o.code, o.status, o.kind,
           c.full_name, c.phone,
           k.full_name, k.phone,
           coalesce((select string_agg(coalesce(s.name, os.adhoc_shop_name), ' · ' order by os.position)
                       from public.order_shops os left join public.shops s on s.id = os.shop_id
                      where os.order_id = o.id), ''),
           coalesce((select sum(i.quantity)::int from public.order_items i where i.order_id = o.id), 0),
           o.basket_total_cents, o.delivery_fee_cents, o.total_cents,
           o.payment_mode, o.needs_help, o.created_at, o.delivered_at
      from public.orders o
      left join public.profiles c on c.id = o.customer_id
      left join public.profiles k on k.id = o.courier_id
     where (p_status is null or p_status = '' or o.status = p_status)
       and (p_search is null or p_search = ''
            or o.code ilike '%' || p_search || '%'
            or c.full_name ilike '%' || p_search || '%'
            or c.phone ilike '%' || p_search || '%'
            or k.full_name ilike '%' || p_search || '%'
            or k.phone ilike '%' || p_search || '%')
     order by o.created_at desc
     limit coalesce(p_limit, 200);
end $$;

create or replace function public.ops_order_detail(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
    perform public._ops_guard();
    select jsonb_build_object(
        'order', to_jsonb(o),
        'customer', (select to_jsonb(p) from public.profiles p where p.id = o.customer_id),
        'courier', (select to_jsonb(p) from public.profiles p where p.id = o.courier_id),
        'shops', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', os.id, 'shop_id', os.shop_id, 'position', os.position,
                    'name', coalesce(s.name, os.adhoc_shop_name), 'address', coalesce(s.address_text, os.adhoc_shop_address),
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
end $$;

-- ---------- المحلات ----------
create or replace function public.ops_shops(p_search text default null)
returns table (
    id uuid, name text, category text, is_open boolean, phone text, address_text text,
    review_status text, rating_avg numeric, rating_count integer,
    orders_count integer, products_count integer, members_count integer, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    return query
    select s.id, s.name, s.category, s.is_open, s.phone, s.address_text,
           s.review_status,
           coalesce((select round(avg(r.stars)::numeric, 2) from public.shop_ratings r where r.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.shop_ratings r where r.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.order_shops os where os.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.products p where p.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.shop_members m where m.shop_id = s.id), 0),
           s.created_at
      from public.shops s
     where (p_search is null or p_search = '' or s.name ilike '%' || p_search || '%' or s.phone ilike '%' || p_search || '%')
     order by s.created_at desc;
end $$;

create or replace function public.ops_shop_detail(p_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
    perform public._ops_guard();
    select jsonb_build_object(
        'shop', to_jsonb(s),
        'members', coalesce((select jsonb_agg(jsonb_build_object('profile_id', m.profile_id, 'is_owner', m.is_owner,
                    'name', p.full_name, 'phone', p.phone))
                  from public.shop_members m left join public.profiles p on p.id = m.profile_id where m.shop_id = s.id), '[]'::jsonb),
        'products', coalesce((select jsonb_agg(to_jsonb(p) order by p.sort_order, p.name) from public.products p where p.shop_id = s.id), '[]'::jsonb),
        'ratings', coalesce((select jsonb_agg(jsonb_build_object('stars', r.stars, 'note', r.note, 'created_at', r.created_at, 'customer', pr.full_name)
                    order by r.created_at desc)
                  from public.shop_ratings r left join public.profiles pr on pr.id = r.customer_id where r.shop_id = s.id), '[]'::jsonb),
        'orders', coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'code', o.code, 'status', o.status,
                    'subtotal_cents', os.subtotal_cents, 'created_at', o.created_at) order by o.created_at desc)
                  from public.order_shops os join public.orders o on o.id = os.order_id where os.shop_id = s.id), '[]'::jsonb)
    ) into v from public.shops s where s.id = p_shop_id;
    if v is null then raise exception 'SHOP_NOT_FOUND'; end if;
    return v;
end $$;

-- ---------- المندوبين ----------
create or replace function public.ops_couriers()
returns table (
    profile_id uuid, full_name text, phone text, is_available boolean, review_status text,
    rating_avg numeric, rating_count integer, capacity_stops integer,
    cash_in_hand_cents integer, earning_open_cents integer, earning_settled_cents integer,
    active_stops integer, deliveries_total integer, last_seen_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    return query
    select k.profile_id, p.full_name, p.phone, k.is_available, k.review_status,
           k.rating_avg, k.rating_count, k.capacity_stops,
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'open'
                        and l.kind in ('courier_collected_delivery', 'courier_collected_customer')), 0),
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'open' and l.kind = 'courier_delivery_earning'), 0),
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'settled' and l.kind = 'courier_delivery_earning'), 0),
           coalesce((select count(distinct o.id)::int from public.orders o
                      where o.courier_id = k.profile_id and o.status in ('assigned', 'picking_up', 'delivering')), 0),
           coalesce((select count(*)::int from public.orders o where o.courier_id = k.profile_id and o.status = 'delivered'), 0),
           k.last_seen_at, k.created_at
      from public.couriers k join public.profiles p on p.id = k.profile_id
     order by k.created_at desc;
end $$;

create or replace function public.ops_courier_detail(p_courier_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
    perform public._ops_guard();
    select jsonb_build_object(
        'courier', to_jsonb(k),
        'profile', (select to_jsonb(p) from public.profiles p where p.id = k.profile_id),
        'documents', coalesce((select jsonb_agg(to_jsonb(d) order by d.uploaded_at desc) from public.documents d where d.profile_id = k.profile_id), '[]'::jsonb),
        'ratings', coalesce((select jsonb_agg(jsonb_build_object('stars', r.stars, 'note', r.note, 'created_at', r.created_at, 'customer', pr.full_name)
                    order by r.created_at desc)
                  from public.courier_ratings r left join public.profiles pr on pr.id = r.customer_id where r.courier_id = k.profile_id), '[]'::jsonb),
        'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'status', o.status,
                    'total_cents', o.total_cents, 'delivery_fee_cents', o.delivery_fee_cents, 'created_at', o.created_at) order by o.created_at desc)
                  from public.orders o where o.courier_id = k.profile_id), '[]'::jsonb),
        'ledger', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from public.cash_ledger l where l.courier_id = k.profile_id), '[]'::jsonb)
    ) into v from public.couriers k where k.profile_id = p_courier_id;
    if v is null then raise exception 'COURIER_NOT_FOUND'; end if;
    return v;
end $$;

-- ---------- العملاء ----------
create or replace function public.ops_customers(p_search text default null)
returns table (
    id uuid, full_name text, phone text, number_confirmed boolean,
    orders_count integer, delivered_count integer, spend_cents integer,
    rating_avg numeric, rating_count integer, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    return query
    select p.id, p.full_name, p.phone, p.number_confirmed,
           coalesce((select count(*)::int from public.orders o where o.customer_id = p.id), 0),
           coalesce((select count(*)::int from public.orders o where o.customer_id = p.id and o.status = 'delivered'), 0),
           coalesce((select sum(o.total_cents)::int from public.orders o where o.customer_id = p.id and o.status = 'delivered'), 0),
           coalesce((select round(avg(r.stars)::numeric, 2) from public.customer_ratings r where r.customer_id = p.id), 0),
           coalesce((select count(*)::int from public.customer_ratings r where r.customer_id = p.id), 0),
           p.created_at
      from public.profiles p
     where p.role = 'customer'
       and (p_search is null or p_search = '' or p.full_name ilike '%' || p_search || '%' or p.phone ilike '%' || p_search || '%')
     order by p.created_at desc;
end $$;

create or replace function public.ops_customer_detail(p_customer_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
    perform public._ops_guard();
    select jsonb_build_object(
        'profile', to_jsonb(p),
        'addresses', coalesce((select jsonb_agg(to_jsonb(a)) from public.customer_addresses a where a.profile_id = p.id), '[]'::jsonb),
        'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'status', o.status, 'kind', o.kind,
                    'total_cents', o.total_cents, 'created_at', o.created_at) order by o.created_at desc)
                  from public.orders o where o.customer_id = p.id), '[]'::jsonb),
        'ratings', coalesce((select jsonb_agg(jsonb_build_object('stars', r.stars, 'note', r.note, 'rater_role', r.rater_role,
                    'created_at', r.created_at) order by r.created_at desc)
                  from public.customer_ratings r where r.customer_id = p.id), '[]'::jsonb)
    ) into v from public.profiles p where p.id = p_customer_id;
    if v is null then raise exception 'CUSTOMER_NOT_FOUND'; end if;
    return v;
end $$;

-- ---------- الفلوس ----------
create or replace function public.ops_ledger(p_limit integer default 300)
returns table (
    id uuid, order_id uuid, order_code text, kind text, amount_cents integer, status text,
    shop_name text, courier_name text, note text, created_at timestamptz, settled_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    return query
    select l.id, l.order_id, o.code, l.kind, l.amount_cents, l.status,
           s.name, p.full_name, l.note, l.created_at, l.settled_at
      from public.cash_ledger l
      left join public.orders o on o.id = l.order_id
      left join public.shops s on s.id = l.shop_id
      left join public.profiles p on p.id = l.courier_id
     order by l.created_at desc
     limit coalesce(p_limit, 300);
end $$;

-- ---------- التقييمات ----------
create or replace function public.ops_ratings(p_limit integer default 300)
returns table (
    kind text, order_id uuid, order_code text, stars smallint, note text,
    target_name text, rater_name text, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    return query
    select 'courier'::text, r.order_id, o.code, r.stars, r.note,
           coalesce(kp.full_name, '—'), coalesce(cp.full_name, '—'), r.created_at
      from public.courier_ratings r
      left join public.orders o on o.id = r.order_id
      left join public.profiles kp on kp.id = r.courier_id
      left join public.profiles cp on cp.id = r.customer_id
    union all
    select 'shop'::text, r.order_id, o.code, r.stars, r.note,
           coalesce(s.name, '—'), coalesce(cp.full_name, '—'), r.created_at
      from public.shop_ratings r
      left join public.orders o on o.id = r.order_id
      left join public.shops s on s.id = r.shop_id
      left join public.profiles cp on cp.id = r.customer_id
    union all
    select 'customer'::text, r.order_id, o.code, r.stars, r.note,
           coalesce(cp.full_name, '—'), coalesce(rp.full_name, '—'), r.created_at
      from public.customer_ratings r
      left join public.orders o on o.id = r.order_id
      left join public.profiles cp on cp.id = r.customer_id
      left join public.profiles rp on rp.id = r.rater_id
     order by created_at desc
     limit coalesce(p_limit, 300);
end $$;

-- ---------- المحادثة ----------
create or replace function public.ops_order_chat(p_order_id uuid)
returns table (id uuid, order_id uuid, author_id uuid, author_role text, author_name text, body text, image_path text, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    return query
    select m.id, m.order_id, m.author_id, m.author_role, p.full_name, m.body, m.image_path, m.created_at
      from public.order_proof_messages m
      left join public.profiles p on p.id = m.author_id
     where m.order_id = p_order_id
     order by m.created_at;
end $$;

-- ---------- وقف مندوب ----------
create or replace function public.ops_stop_courier(p_courier_id uuid, p_stop boolean default true)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
    perform public._ops_guard();
    update public.couriers set is_available = not p_stop where profile_id = p_courier_id;
end $$;

grant execute on function public._ops_guard() to authenticated;
grant execute on function public.ops_orders(text, text, integer) to authenticated;
grant execute on function public.ops_order_detail(uuid) to authenticated;
grant execute on function public.ops_shops(text) to authenticated;
grant execute on function public.ops_shop_detail(uuid) to authenticated;
grant execute on function public.ops_couriers() to authenticated;
grant execute on function public.ops_courier_detail(uuid) to authenticated;
grant execute on function public.ops_customers(text) to authenticated;
grant execute on function public.ops_customer_detail(uuid) to authenticated;
grant execute on function public.ops_ledger(integer) to authenticated;
grant execute on function public.ops_ratings(integer) to authenticated;
grant execute on function public.ops_order_chat(uuid) to authenticated;
grant execute on function public.ops_stop_courier(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
