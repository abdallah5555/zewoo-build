-- 0112: shop staff permissions are flags the owner sets, not fixed roles.
--
-- 0111 shipped owner/manager/cashier as the gate. He wants the owner to decide
-- per person, so the gate is now a jsonb permissions object on the membership
-- row. The role name stays as a template label only. The owner always holds
-- every permission, and manage_staff is never granted to anyone but the owner.
--
-- The eight keys, exactly: orders, counter_sales, stock_counts, edit_products,
-- today_money, cost_profit, shop_details, manage_staff.
-- A missing key means false, except orders, which defaults to true.

alter table public.shop_members
  add column if not exists permissions jsonb not null default '{}'::jsonb;

-- Backfill from the roles 0111 handed out, so nobody loses what they had.
update public.shop_members set permissions = jsonb_build_object(
    'orders', true, 'counter_sales', true, 'stock_counts', true,
    'edit_products', true, 'today_money', true, 'cost_profit', true,
    'shop_details', true, 'manage_staff', false)
 where role = 'owner' and permissions = '{}'::jsonb;

update public.shop_members set permissions = jsonb_build_object(
    'orders', true, 'counter_sales', true, 'stock_counts', true,
    'edit_products', true, 'today_money', true, 'cost_profit', false,
    'shop_details', true, 'manage_staff', false)
 where role = 'manager' and permissions = '{}'::jsonb;

update public.shop_members set permissions = jsonb_build_object(
    'orders', true, 'counter_sales', true, 'stock_counts', true,
    'edit_products', false, 'today_money', false, 'cost_profit', false,
    'shop_details', false, 'manage_staff', false)
 where role = 'cashier' and permissions = '{}'::jsonb;

alter table public.shop_members alter column role set default 'custom';

-- The one place that answers "may this person do X in this shop".
create or replace function public.shop_has_perm(p_shop_id uuid, p_perm text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
      from public.shop_members m
     where m.shop_id = p_shop_id
       and m.profile_id = auth.uid()
       and (
         m.role = 'owner'
         or (p_perm <> 'manage_staff' and case p_perm
              when 'orders'        then coalesce((m.permissions->>'orders')::boolean, true)
              when 'counter_sales' then coalesce((m.permissions->>'counter_sales')::boolean, false)
              when 'stock_counts'  then coalesce((m.permissions->>'stock_counts')::boolean, false)
              when 'edit_products' then coalesce((m.permissions->>'edit_products')::boolean, false)
              when 'today_money'   then coalesce((m.permissions->>'today_money')::boolean, false)
              when 'cost_profit'   then coalesce((m.permissions->>'cost_profit')::boolean, false)
              when 'shop_details'  then coalesce((m.permissions->>'shop_details')::boolean, false)
              else false
            end)
       ));
$$;

revoke all on function public.shop_has_perm(uuid, text) from public, anon;
grant execute on function public.shop_has_perm(uuid, text) to authenticated;

-- ما يقدره الشخص في المحل، عشان التطبيق يخفي اللي مش مسموح قبل ما يبعته.
create or replace function public.shop_my_permissions(p_shop_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'role', m.role,
    'is_owner', (m.role = 'owner'),
    'orders',        (m.role = 'owner' or coalesce((m.permissions->>'orders')::boolean, true)),
    'counter_sales', (m.role = 'owner' or coalesce((m.permissions->>'counter_sales')::boolean, false)),
    'stock_counts',  (m.role = 'owner' or coalesce((m.permissions->>'stock_counts')::boolean, false)),
    'edit_products', (m.role = 'owner' or coalesce((m.permissions->>'edit_products')::boolean, false)),
    'today_money',   (m.role = 'owner' or coalesce((m.permissions->>'today_money')::boolean, false)),
    'cost_profit',   (m.role = 'owner' or coalesce((m.permissions->>'cost_profit')::boolean, false)),
    'shop_details',  (m.role = 'owner' or coalesce((m.permissions->>'shop_details')::boolean, false)),
    'manage_staff',  (m.role = 'owner')
  )
  from public.shop_members m
 where m.shop_id = p_shop_id and m.profile_id = auth.uid();
$$;

revoke all on function public.shop_my_permissions(uuid) from public, anon;
grant execute on function public.shop_my_permissions(uuid) to authenticated;

-- كل المحلات اللي الشخص عضو فيها. التطبيق بيسأل عنها عشان يعرف يودّي عميل بقى
-- موظف على شاشات المحل من غير ما يغيّر دوره في profiles.
create or replace function public.my_shops()
returns table (shop_id uuid, name text, role text, permissions jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.id, s.name, m.role, public.shop_my_permissions(s.id)
    from public.shop_members m
    join public.shops s on s.id = m.shop_id
   where m.profile_id = auth.uid()
   order by s.name;
$$;

revoke all on function public.my_shops() from public, anon;
grant execute on function public.my_shops() to authenticated;

-- Policies now read the permission, not the role name.
drop policy if exists products_write on public.products;
create policy products_write on public.products
  for all to authenticated
  using (is_ops() or shop_has_perm(shop_id, 'edit_products'))
  with check (is_ops() or shop_has_perm(shop_id, 'edit_products'));

drop policy if exists shops_update on public.shops;
create policy shops_update on public.shops
  for update to authenticated
  using (is_ops() or shop_has_perm(id, 'shop_details'))
  with check (is_ops() or shop_has_perm(id, 'shop_details'));

-- Deleting the shop stays owner-only.
drop policy if exists shops_delete on public.shops;
create policy shops_delete on public.shops
  for delete to authenticated
  using (is_ops() or is_shop_owner(id));

drop policy if exists product_costs_owner on public.product_costs;
create policy product_costs_owner on public.product_costs
  for all to authenticated
  using (
    exists (select 1 from public.products p
             where p.id = product_id and shop_has_perm(p.shop_id, 'cost_profit'))
  )
  with check (
    exists (select 1 from public.products p
             where p.id = product_id and shop_has_perm(p.shop_id, 'cost_profit'))
  );

drop policy if exists shop_counter_sales_read on public.shop_counter_sales;
create policy shop_counter_sales_read on public.shop_counter_sales
  for select to authenticated
  using (shop_has_perm(shop_id, 'today_money'));

drop policy if exists shop_members_read on public.shop_members;
create policy shop_members_read on public.shop_members
  for select to authenticated
  using (profile_id = auth.uid() or is_ops() or shop_has_perm(shop_id, 'manage_staff'));

create or replace function public.is_order_shop_perm(p_order_shop_id uuid, p_perm text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.order_shops os
     where os.id = p_order_shop_id and public.shop_has_perm(os.shop_id, p_perm));
$$;
revoke all on function public.is_order_shop_perm(uuid, text) from public, anon;
grant execute on function public.is_order_shop_perm(uuid, text) to authenticated;

drop policy if exists cash_ledger_read on public.cash_ledger;
create policy cash_ledger_read on public.cash_ledger
  for select to authenticated
  using (
    courier_id = auth.uid()
    or is_ops()
    or (order_shop_id is not null
        and can_see_order_shop(order_shop_id)
        and is_order_shop_perm(order_shop_id, 'today_money'))
  );

-- A counter sale needs counter_sales, not just membership.
create or replace function public.shop_counter_sale(p_product_id uuid, p_quantity integer default 1)
returns public.products language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_product public.products;
  v_cost integer;
begin
  if p_quantity is null or p_quantity < 1 then raise exception 'BAD_QUANTITY'; end if;

  select * into v_product from public.products where id = p_product_id for update;
  if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;

  if not public.shop_has_perm(v_product.shop_id, 'counter_sales') then
    raise exception 'NOT_ALLOWED';
  end if;

  -- صنف مش بيتتبع مخزونه (stock_qty فاضي) بيتحسب عادي من غير خصم.
  if v_product.stock_qty is not null then
    if v_product.stock_qty < p_quantity then raise exception 'NOT_ENOUGH_STOCK'; end if;
    update public.products
       set stock_qty = stock_qty - p_quantity, updated_at = now()
     where id = p_product_id
     returning * into v_product;
  end if;

  select cost_cents into v_cost from public.product_costs where product_id = p_product_id;

  insert into public.shop_counter_sales (shop_id, product_id, quantity, unit_price_cents, unit_cost_cents)
  values (v_product.shop_id, p_product_id, p_quantity, v_product.price_cents, v_cost);

  return v_product;
end $$;

revoke all on function public.shop_counter_sale(uuid, integer) from public, anon;
grant execute on function public.shop_counter_sale(uuid, integer) to authenticated;

-- shop_day is today_money. shop_stock_day carries cost and profit, so cost_profit.
create or replace function public.shop_day(p_shop_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
    v_count integer := 0;
    v_sold  integer := 0;
    v_orders jsonb := '[]'::jsonb;
    v_refund_count integer := 0;
    v_refund_sum integer := 0;
    v_refunds jsonb := '[]'::jsonb;
begin
    if not (public.my_role() = 'ops' or public.shop_has_perm(p_shop_id, 'today_money')) then
        raise exception 'NOT_ALLOWED';
    end if;

    select count(*), coalesce(sum(os.subtotal_cents), 0)
      into v_count, v_sold
      from public.order_shops os
      join public.orders o on o.id = os.order_id
     where os.shop_id = p_shop_id
       and os.created_at >= v_start
       and os.status not in ('rejected', 'dropped')
       and o.status not in ('cancelled', 'failed');

    select coalesce(jsonb_agg(row_to_json(t) order by t.at desc), '[]'::jsonb) into v_orders
      from (
        select o.code, o.status as order_status, os.status as stop_status,
               os.subtotal_cents, os.payment_method, os.payment_status,
               os.created_at as at
          from public.order_shops os
          join public.orders o on o.id = os.order_id
         where os.shop_id = p_shop_id
           and os.created_at >= v_start
         order by os.created_at desc
         limit 50
      ) t;

    select count(*), coalesce(sum(os.subtotal_cents), 0)
      into v_refund_count, v_refund_sum
      from public.order_shops os
     where os.shop_id = p_shop_id
       and os.payment_status = 'refunded'
       and os.refund_returned_at is null;

    select coalesce(jsonb_agg(row_to_json(r) order by r.at), '[]'::jsonb) into v_refunds
      from (
        select o.code, os.subtotal_cents as amount_cents, os.created_at as at,
               pr.full_name as customer_name, pr.phone as customer_phone
          from public.order_shops os
          join public.orders o on o.id = os.order_id
          left join public.profiles pr on pr.id = o.customer_id
         where os.shop_id = p_shop_id
           and os.payment_status = 'refunded'
           and os.refund_returned_at is null
      ) r;

    return jsonb_build_object(
        'day_start', v_start,
        'orders_count', v_count,
        'sold_cents', v_sold,
        'refund_owed_count', v_refund_count,
        'refund_owed_cents', v_refund_sum,
        'net_cents', v_sold - v_refund_sum,
        'orders', v_orders,
        'refunds', v_refunds);
end $function$;

create or replace function public.shop_stock_day(p_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_day date := (now() at time zone 'Africa/Cairo')::date;
  v_start timestamptz := v_day::timestamp at time zone 'Africa/Cairo';
  v_result jsonb;
begin
  if not (public.my_role() = 'ops' or public.shop_has_perm(p_shop_id, 'cost_profit')) then
    raise exception 'NOT_ALLOWED';
  end if;

  with app as (
    select coalesce(sum(oi.quantity), 0) as qty,
           coalesce(sum(oi.line_total_cents), 0) as revenue,
           coalesce(sum(coalesce(pc.cost_cents, 0) * oi.quantity), 0) as cost
      from public.order_items oi
      join public.order_shops os on os.id = oi.order_shop_id
      join public.orders o on o.id = os.order_id
      left join public.product_costs pc on pc.product_id = oi.product_id
     where os.shop_id = p_shop_id
       and os.created_at >= v_start
       and os.status not in ('rejected', 'dropped')
       and o.status not in ('cancelled', 'failed')
  ),
  counter as (
    select coalesce(sum(quantity), 0) as qty,
           coalesce(sum(quantity * unit_price_cents), 0) as revenue,
           coalesce(sum(quantity * coalesce(unit_cost_cents, 0)), 0) as cost
      from public.shop_counter_sales
     where shop_id = p_shop_id and sold_at >= v_start
  ),
  stock as (
    select coalesce(sum(coalesce(p.stock_qty, 0) * coalesce(pc.cost_cents, 0)), 0) as value
      from public.products p
      left join public.product_costs pc on pc.product_id = p.id
     where p.shop_id = p_shop_id
  )
  select jsonb_build_object(
    'day', v_day,
    'sold_count', (select qty from app) + (select qty from counter),
    'revenue_cents', (select revenue from app) + (select revenue from counter),
    'cost_cents', (select cost from app) + (select cost from counter),
    'profit_cents', ((select revenue from app) + (select revenue from counter))
                  - ((select cost from app) + (select cost from counter)),
    'app_qty', (select qty from app),
    'app_revenue_cents', (select revenue from app),
    'app_cost_cents', (select cost from app),
    'counter_qty', (select qty from counter),
    'counter_revenue_cents', (select revenue from counter),
    'counter_cost_cents', (select cost from counter),
    'stock_value_cents', (select value from stock),
    'low_stock', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'stock', stock_qty,
               'threshold', coalesce(low_stock_threshold, 5))), '[]'::jsonb)
        from public.products
       where shop_id = p_shop_id
         and stock_qty is not null
         and stock_qty <= coalesce(low_stock_threshold, 5)
    )
  ) into v_result;

  return v_result;
end $$;

revoke all on function public.shop_day(uuid) from public, anon;
grant execute on function public.shop_day(uuid) to authenticated;
revoke all on function public.shop_stock_day(uuid) from public, anon;
grant execute on function public.shop_stock_day(uuid) to authenticated;

-- The eight keys, checked and defaulted in one place.
create or replace function public._shop_permissions(p_role text, p_permissions jsonb)
returns jsonb language plpgsql immutable as $$
declare
  v_template jsonb;
  v_out jsonb;
begin
  v_template := case coalesce(p_role, '')
    when 'manager' then jsonb_build_object(
      'orders', true, 'counter_sales', true, 'stock_counts', true,
      'edit_products', true, 'today_money', true, 'cost_profit', false,
      'shop_details', true, 'manage_staff', false)
    when 'cashier' then jsonb_build_object(
      'orders', true, 'counter_sales', true, 'stock_counts', true,
      'edit_products', false, 'today_money', false, 'cost_profit', false,
      'shop_details', false, 'manage_staff', false)
    when '' then '{}'::jsonb
    else null
  end;

  if v_template is null then raise exception 'BAD_ROLE'; end if;

  if p_permissions is not null and p_permissions <> '{}'::jsonb then
    if jsonb_typeof(p_permissions) <> 'object' then raise exception 'BAD_PERMISSION'; end if;
    if exists (
      select 1 from jsonb_each(p_permissions) f
       where f.key not in ('orders','counter_sales','stock_counts','edit_products',
                           'today_money','cost_profit','shop_details','manage_staff')
          or jsonb_typeof(f.value) <> 'boolean'
    ) then
      raise exception 'BAD_PERMISSION';
    end if;
    -- manage_staff is never granted to anyone: the owner keeps it.
    if p_permissions ? 'manage_staff' then raise exception 'BAD_PERMISSION'; end if;
  end if;

  v_out := v_template || coalesce(p_permissions, '{}'::jsonb);
  v_out := v_out || jsonb_build_object('manage_staff', false);
  return v_out;
end $$;

revoke all on function public._shop_permissions(text, jsonb) from public, anon, authenticated;

-- صلاحيات عضو معيّن، مش صلاحيات اللي بيسأل. القوائم محتاجة دي.
create or replace function public._shop_perms_of(p_shop_id uuid, p_profile_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'role', m.role,
    'is_owner', (m.role = 'owner'),
    'orders',        (m.role = 'owner' or coalesce((m.permissions->>'orders')::boolean, true)),
    'counter_sales', (m.role = 'owner' or coalesce((m.permissions->>'counter_sales')::boolean, false)),
    'stock_counts',  (m.role = 'owner' or coalesce((m.permissions->>'stock_counts')::boolean, false)),
    'edit_products', (m.role = 'owner' or coalesce((m.permissions->>'edit_products')::boolean, false)),
    'today_money',   (m.role = 'owner' or coalesce((m.permissions->>'today_money')::boolean, false)),
    'cost_profit',   (m.role = 'owner' or coalesce((m.permissions->>'cost_profit')::boolean, false)),
    'shop_details',  (m.role = 'owner' or coalesce((m.permissions->>'shop_details')::boolean, false)),
    'manage_staff',  (m.role = 'owner')
  )
  from public.shop_members m
 where m.shop_id = p_shop_id and m.profile_id = p_profile_id;
$$;

revoke all on function public._shop_perms_of(uuid, uuid) from public, anon, authenticated;

-- Staff, owner only. The return shape changed, so the old one goes first.
drop function if exists public.shop_staff_list(uuid);

create or replace function public.shop_staff_list(p_shop_id uuid)
returns table (profile_id uuid, name text, phone text, role text, permissions jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (is_ops() or public.shop_has_perm(p_shop_id, 'manage_staff')) then
    raise exception 'NOT_ALLOWED';
  end if;

  return query
    select m.profile_id, pr.full_name, pr.phone, m.role,
           public._shop_perms_of(p_shop_id, m.profile_id), m.created_at
      from public.shop_members m
      join public.profiles pr on pr.id = m.profile_id
     where m.shop_id = p_shop_id
     order by case m.role when 'owner' then 0 when 'manager' then 1 when 'cashier' then 2 else 3 end,
              m.created_at;
end $$;

create or replace function public.shop_staff_invite(
  p_shop_id uuid, p_phone text, p_role text default 'cashier', p_permissions jsonb default '{}'::jsonb)
returns table (profile_id uuid, name text, phone text, role text, permissions jsonb, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone text := public.normalize_phone(p_phone);
  v_profile public.profiles;
  v_perms jsonb := public._shop_permissions(p_role, p_permissions);
begin
  if not public.shop_has_perm(p_shop_id, 'manage_staff') then raise exception 'NOT_ALLOWED'; end if;
  if v_phone is null or btrim(v_phone) = '' then raise exception 'NO_SUCH_ACCOUNT'; end if;

  select pr.* into v_profile from public.profiles pr where pr.phone = v_phone limit 1;
  if not found then raise exception 'NO_SUCH_ACCOUNT'; end if;
  if exists (select 1 from public.couriers c where c.profile_id = v_profile.id) then
    raise exception 'COURIER_CANNOT_BE_STAFF';
  end if;

  if exists (select 1 from public.shop_members m
              where m.shop_id = p_shop_id and m.profile_id = v_profile.id) then
    raise exception 'ALREADY_MEMBER';
  end if;

  insert into public.shop_members (shop_id, profile_id, role, is_owner, permissions)
  values (p_shop_id, v_profile.id, p_role, false, v_perms);

  return query
    select m.profile_id, pr.full_name, pr.phone, m.role,
           public._shop_perms_of(p_shop_id, m.profile_id), m.created_at
      from public.shop_members m
      join public.profiles pr on pr.id = m.profile_id
     where m.shop_id = p_shop_id and m.profile_id = v_profile.id;
end $$;

create or replace function public.shop_staff_update(
  p_shop_id uuid, p_profile_id uuid, p_role text, p_permissions jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_target text;
  v_perms jsonb;
begin
  if not public.shop_has_perm(p_shop_id, 'manage_staff') then raise exception 'NOT_ALLOWED'; end if;

  -- الصاحب نفسه مش بيتعدّل من هنا، والفحص ده قبل أي تحقق من الصلاحيات.
  select m.role into v_target from public.shop_members m
   where m.shop_id = p_shop_id and m.profile_id = p_profile_id;
  if not found then raise exception 'NOT_A_MEMBER'; end if;
  if v_target = 'owner' then raise exception 'NOT_OWNER'; end if;

  v_perms := public._shop_permissions(p_role, p_permissions);

  update public.shop_members
     set role = coalesce(nullif(p_role, ''), role),
         permissions = v_perms
   where shop_id = p_shop_id and profile_id = p_profile_id;

  return v_perms;
end $$;

create or replace function public.shop_staff_remove(p_shop_id uuid, p_profile_id uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text;
begin
  if not public.shop_has_perm(p_shop_id, 'manage_staff') then raise exception 'NOT_ALLOWED'; end if;

  select m.role into v_role from public.shop_members m
   where m.shop_id = p_shop_id and m.profile_id = p_profile_id;
  if not found then raise exception 'NOT_A_MEMBER'; end if;
  if v_role = 'owner' then raise exception 'CANNOT_REMOVE_OWNER'; end if;

  delete from public.shop_members where shop_id = p_shop_id and profile_id = p_profile_id;
  return true;
end $$;

revoke all on function public.shop_staff_list(uuid) from public, anon;
revoke all on function public.shop_staff_invite(uuid, text, text, jsonb) from public, anon;
revoke all on function public.shop_staff_update(uuid, uuid, text, jsonb) from public, anon;
revoke all on function public.shop_staff_remove(uuid, uuid) from public, anon;
grant execute on function public.shop_staff_list(uuid) to authenticated;
grant execute on function public.shop_staff_invite(uuid, text, text, jsonb) to authenticated;
grant execute on function public.shop_staff_update(uuid, uuid, text, jsonb) to authenticated;
grant execute on function public.shop_staff_remove(uuid, uuid) to authenticated;

-- The 0111 role-based signatures go away so nothing calls the old path.
drop function if exists public.shop_staff_invite(uuid, text, text);
drop function if exists public.shop_staff_update_permissions(uuid, uuid, jsonb);

-- order_shop_transition: the orders permission instead of bare membership.
CREATE OR REPLACE FUNCTION public.order_shop_transition(p_order_shop_id uuid, p_target text, p_note text DEFAULT NULL::text)
 RETURNS order_shops
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

    -- An order that is cancelled or failed is over. The shop cannot accept, start,
    -- finish or drop it any more, because the work it is holding no longer exists.
    if v_order.status in ('cancelled', 'failed') and not v_ops then
        raise exception 'ORDER_TOO_LATE_%', v_order.status;
    end if;

    -- العضو لازم يكون معاه صلاحية الأوردر، مش مجرد عضو في المحل.
    v_member   := public.shop_has_perm(v_shop.shop_id, 'orders');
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
        if v_order.status not in ('placed', 'confirmed', 'ready', 'assigned') then
            raise exception 'ORDER_TOO_LATE_%', v_order.status;
        end if;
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

    -- المحل خرج من السلة: نرجّع التحويل لو كان اتحوّل، ونعيد حساب السعر
    if p_target in ('rejected', 'dropped') then
        perform public._refund_shop_payment(p_order_shop_id);
        perform public._recompute_order_fee(v_order.id);
    end if;

    perform public._order_advance(v_order.id);

    select * into v_shop from public.order_shops where id = p_order_shop_id;
    return v_shop;
end $function$;
