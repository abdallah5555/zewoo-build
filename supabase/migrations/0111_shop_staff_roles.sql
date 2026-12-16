-- 0111: shop staff accounts, and the app/counter split in shop_stock_day.
--
-- Three roles on the membership row: owner, manager, cashier. The rule that
-- matters is money: cost and profit are the owner's eyes only, a manager sees
-- the shop's money but never cost, and a cashier runs orders and the counter
-- without seeing either. is_owner stays, glued to role = 'owner', because a
-- lot of existing policies and functions still read it.

alter table public.shop_members
  add column if not exists role text;

update public.shop_members
   set role = case when is_owner then 'owner' else 'cashier' end
 where role is null or role not in ('owner', 'manager', 'cashier');

alter table public.shop_members
  alter column role set default 'owner';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shop_members_role_check') then
    alter table public.shop_members
      add constraint shop_members_role_check check (role in ('owner', 'manager', 'cashier'));
  end if;
end $$;

alter table public.shop_members alter column role set not null;

-- is_owner is never written by hand again: it follows the role.
create or replace function public._tg_shop_member_role()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.role := coalesce(new.role, case when new.is_owner then 'owner' else 'cashier' end);
  new.is_owner := (new.role = 'owner');
  return new;
end $$;

drop trigger if exists shop_members_role on public.shop_members;
create trigger shop_members_role before insert or update on public.shop_members
for each row execute function public._tg_shop_member_role();

revoke all on function public._tg_shop_member_role() from public, anon, authenticated;

-- من أنا في المحل ده: owner أو manager أو cashier، وnull لو مش من أعضائه.
create or replace function public.shop_my_role(p_shop_id uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select m.role from public.shop_members m
   where m.shop_id = p_shop_id and m.profile_id = auth.uid();
$$;

create or replace function public.is_shop_owner(p_shop_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.shop_members m
                  where m.shop_id = p_shop_id and m.profile_id = auth.uid() and m.role = 'owner');
$$;

create or replace function public.is_shop_manager(p_shop_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.shop_members m
                  where m.shop_id = p_shop_id and m.profile_id = auth.uid()
                    and m.role in ('owner', 'manager'));
$$;

revoke all on function public.shop_my_role(uuid) from public, anon;
revoke all on function public.is_shop_owner(uuid) from public, anon;
revoke all on function public.is_shop_manager(uuid) from public, anon;
grant execute on function public.shop_my_role(uuid) to authenticated;
grant execute on function public.is_shop_owner(uuid) to authenticated;
grant execute on function public.is_shop_manager(uuid) to authenticated;

-- Cost: owner only, and now by role rather than by the mirrored flag.
drop policy if exists product_costs_owner on public.product_costs;
create policy product_costs_owner on public.product_costs
  for all to authenticated
  using (
    exists (select 1 from public.products p
              join public.shop_members m on m.shop_id = p.shop_id
             where p.id = product_id and m.profile_id = auth.uid() and m.role = 'owner')
  )
  with check (
    exists (select 1 from public.products p
              join public.shop_members m on m.shop_id = p.shop_id
             where p.id = product_id and m.profile_id = auth.uid() and m.role = 'owner')
  );

-- Editing the menu and the shop: owner and manager. A cashier still reads them.
drop policy if exists products_write on public.products;
create policy products_write on public.products
  for all to authenticated
  using (is_ops() or is_shop_manager(shop_id))
  with check (is_ops() or is_shop_manager(shop_id));

drop policy if exists shops_update on public.shops;
create policy shops_update on public.shops
  for update to authenticated
  using (is_ops() or is_shop_manager(id))
  with check (is_ops() or is_shop_manager(id));

-- Deleting the shop: the owner.
drop policy if exists shops_delete on public.shops;
create policy shops_delete on public.shops
  for delete to authenticated
  using (is_ops() or is_shop_owner(id));

-- Counter sales are money: a cashier rings them up, an owner or manager reads them.
drop policy if exists shop_counter_sales_read on public.shop_counter_sales;
create policy shop_counter_sales_read on public.shop_counter_sales
  for select to authenticated
  using (
    exists (select 1 from public.shop_members m
             where m.shop_id = shop_counter_sales.shop_id and m.profile_id = auth.uid()
               and m.role in ('owner', 'manager'))
  );

-- Ledger lines for a shop's order are money too.
create or replace function public.is_order_shop_manager(p_order_shop_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.order_shops os
      join public.shop_members m on m.shop_id = os.shop_id
     where os.id = p_order_shop_id and m.profile_id = auth.uid()
       and m.role in ('owner', 'manager'));
$$;
revoke all on function public.is_order_shop_manager(uuid) from public, anon;
grant execute on function public.is_order_shop_manager(uuid) to authenticated;

drop policy if exists cash_ledger_read on public.cash_ledger;
create policy cash_ledger_read on public.cash_ledger
  for select to authenticated
  using (
    courier_id = auth.uid()
    or is_ops()
    or (order_shop_id is not null and can_see_order_shop(order_shop_id) and is_order_shop_manager(order_shop_id))
  );

-- A member may always see their own row; the roster is for owner and manager.
drop policy if exists shop_members_read on public.shop_members;
create policy shop_members_read on public.shop_members
  for select to authenticated
  using (profile_id = auth.uid() or is_ops() or is_shop_manager(shop_id));

-- A self-insert is only the first member of a brand new shop, and they are the owner.
drop policy if exists shop_members_insert on public.shop_members;
create policy shop_members_insert on public.shop_members
  for insert to authenticated
  with check (
    is_ops()
    or (profile_id = auth.uid() and role = 'owner' and shop_has_no_members(shop_id))
  );

-- Staff, for the owner.
create or replace function public.shop_staff_list(p_shop_id uuid)
returns table (profile_id uuid, name text, phone text, role text, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (is_ops() or is_shop_manager(p_shop_id)) then
    raise exception 'NOT_ALLOWED';
  end if;

  return query
    select m.profile_id, p.full_name, p.phone, m.role, m.created_at
      from public.shop_members m
      join public.profiles p on p.id = m.profile_id
     where m.shop_id = p_shop_id
     order by case m.role when 'owner' then 0 when 'manager' then 1 else 2 end, m.created_at;
end $$;

create or replace function public.shop_staff_invite(p_shop_id uuid, p_phone text, p_role text)
returns table (profile_id uuid, name text, phone text, role text, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone text := public.normalize_phone(p_phone);
  v_profile public.profiles;
begin
  if not is_shop_owner(p_shop_id) then raise exception 'NOT_OWNER'; end if;
  if p_role is null or p_role not in ('manager', 'cashier') then raise exception 'BAD_ROLE'; end if;
  if v_phone is null or btrim(v_phone) = '' then raise exception 'NO_SUCH_ACCOUNT'; end if;

  select pr.* into v_profile from public.profiles pr where pr.phone = v_phone limit 1;
  if not found then raise exception 'NO_SUCH_ACCOUNT'; end if;

  if exists (select 1 from public.shop_members m
              where m.shop_id = p_shop_id and m.profile_id = v_profile.id) then
    raise exception 'ALREADY_MEMBER';
  end if;

  insert into public.shop_members (shop_id, profile_id, role, is_owner)
  values (p_shop_id, v_profile.id, p_role, false);

  return query
    select m.profile_id, pr.full_name, pr.phone, m.role, m.created_at
      from public.shop_members m
      join public.profiles pr on pr.id = m.profile_id
     where m.shop_id = p_shop_id and m.profile_id = v_profile.id;
end $$;

create or replace function public.shop_staff_remove(p_shop_id uuid, p_profile_id uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text;
begin
  if not is_shop_owner(p_shop_id) then raise exception 'NOT_OWNER'; end if;

  select m.role into v_role from public.shop_members m
   where m.shop_id = p_shop_id and m.profile_id = p_profile_id;
  if not found then raise exception 'NOT_A_MEMBER'; end if;
  if v_role = 'owner' then raise exception 'CANNOT_REMOVE_OWNER'; end if;

  delete from public.shop_members where shop_id = p_shop_id and profile_id = p_profile_id;
  return true;
end $$;

revoke all on function public.shop_staff_list(uuid) from public, anon;
revoke all on function public.shop_staff_invite(uuid, text, text) from public, anon;
revoke all on function public.shop_staff_remove(uuid, uuid) from public, anon;
grant execute on function public.shop_staff_list(uuid) to authenticated;
grant execute on function public.shop_staff_invite(uuid, text, text) to authenticated;
grant execute on function public.shop_staff_remove(uuid, uuid) to authenticated;

-- shop_day is the shop's money: owner and manager, never a cashier.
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
    if not (public.my_role() = 'ops' or public.is_shop_manager(p_shop_id)) then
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

    -- Anything still owed back, whatever day it came from: the money is with the
    -- shop until it sends it, so it stays on the counter until ops closes it.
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

-- shop_stock_day: owner only, and now split into app and counter, using the
-- same exclusions shop_day uses so the two can never disagree.
create or replace function public.shop_stock_day(p_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_day date := (now() at time zone 'Africa/Cairo')::date;
  v_start timestamptz := v_day::timestamp at time zone 'Africa/Cairo';
  v_result jsonb;
begin
  if not (public.my_role() = 'ops' or public.is_shop_owner(p_shop_id)) then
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

revoke all on function public.shop_stock_day(uuid) from public, anon;
grant execute on function public.shop_stock_day(uuid) to authenticated;
