-- 0110: light inventory for the shop — cost, stock, counter sales, today's numbers.
--
-- This is the build agent's spec, rewritten after review. Four things in the
-- original would have shipped broken or public, and each fix is marked below:
--   A. it put cost_cents on products, and products_read lets every signed-in
--      user select every product, so every customer could read what the shop
--      pays. Cost now lives in its own table, owner-only.
--   B. it checked shops.owner_id, a column that does not exist; ownership is
--      shop_members.is_owner. Every counter sale would have thrown.
--   C. it hung the stock trigger on orders.status = 'accepted', but an order
--      never has that status; acceptance is order_shops.status. Stock would
--      never have been taken.
--   D. nothing stopped a second deduction or a double restore. order_shops now
--      carries stock_taken, so each shop's stock moves exactly once.

-- A. Cost, owner-only.
create table if not exists public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  cost_cents integer not null default 0 check (cost_cents >= 0),
  updated_at timestamptz not null default now()
);

alter table public.product_costs enable row level security;
revoke all on public.product_costs from public, anon;
grant select, insert, update, delete on public.product_costs to authenticated;

drop policy if exists product_costs_owner on public.product_costs;
create policy product_costs_owner on public.product_costs
  for all to authenticated
  using (
    exists (
      select 1
        from public.products p
        join public.shop_members m on m.shop_id = p.shop_id
       where p.id = product_id and m.profile_id = auth.uid() and m.is_owner
    )
  )
  with check (
    exists (
      select 1
        from public.products p
        join public.shop_members m on m.shop_id = p.shop_id
       where p.id = product_id and m.profile_id = auth.uid() and m.is_owner
    )
  );

-- D. One flag per shop on the order: stock moved, or it did not.
alter table public.order_shops
  add column if not exists stock_taken boolean not null default false;

-- Stock helpers. They are internal: only the triggers below may run them.
create or replace function public._stock_take(p_order_shop_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- greatest(0, …) عشان المخزون ما ينزلش تحت الصفر لو حصل بيع زيادة.
  update public.products p
     set stock_qty = greatest(0, p.stock_qty - oi.quantity), updated_at = now()
    from public.order_items oi
   where oi.order_shop_id = p_order_shop_id
     and p.id = oi.product_id
     and p.stock_qty is not null;
end $$;

create or replace function public._stock_give_back(p_order_shop_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.products p
     set stock_qty = coalesce(p.stock_qty, 0) + oi.quantity, updated_at = now()
    from public.order_items oi
   where oi.order_shop_id = p_order_shop_id
     and p.id = oi.product_id
     and p.stock_qty is not null;
end $$;

revoke all on function public._stock_take(uuid) from public, anon, authenticated;
revoke all on function public._stock_give_back(uuid) from public, anon, authenticated;

-- C+D. A shop accepting its part of the order takes stock; rejecting it gives
-- the stock back. BEFORE UPDATE so stock_taken is written in the same row write
-- and the trigger cannot call itself.
create or replace function public._tg_order_shop_stock()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' and not old.stock_taken then
    perform public._stock_take(new.id);
    new.stock_taken := true;
  elsif new.status in ('rejected', 'dropped') and old.stock_taken then
    perform public._stock_give_back(new.id);
    new.stock_taken := false;
  end if;
  return new;
end $$;

drop trigger if exists order_shops_stock on public.order_shops;
create trigger order_shops_stock before update of status on public.order_shops
for each row execute function public._tg_order_shop_stock();

revoke all on function public._tg_order_shop_stock() from public, anon, authenticated;

-- The whole order dying gives back whatever was still taken.
create or replace function public._tg_order_stock_cancel()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row record;
begin
  if new.status in ('cancelled', 'failed') and old.status is distinct from new.status then
    for v_row in select id from public.order_shops where order_id = new.id and stock_taken loop
      perform public._stock_give_back(v_row.id);
      update public.order_shops set stock_taken = false where id = v_row.id;
    end loop;
  end if;
  return null;
end $$;

drop trigger if exists orders_stock_cancel on public.orders;
create trigger orders_stock_cancel after update of status on public.orders
for each row execute function public._tg_order_stock_cancel();

revoke all on function public._tg_order_stock_cancel() from public, anon, authenticated;

-- B. A sale at the counter. Any member of that shop may ring it up, nobody else.
create table if not exists public.shop_counter_sales (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  unit_price_cents integer not null,
  unit_cost_cents integer,
  sold_at timestamptz not null default now()
);

alter table public.shop_counter_sales enable row level security;
revoke all on public.shop_counter_sales from public, anon;
grant select on public.shop_counter_sales to authenticated;

drop policy if exists shop_counter_sales_read on public.shop_counter_sales;
create policy shop_counter_sales_read on public.shop_counter_sales
  for select to authenticated
  using (
    exists (
      select 1 from public.shop_members m
       where m.shop_id = shop_counter_sales.shop_id and m.profile_id = auth.uid()
    )
  );

create or replace function public.shop_counter_sale(p_product_id uuid, p_quantity integer default 1)
returns public.products language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_product public.products;
  v_cost integer;
begin
  if p_quantity is null or p_quantity < 1 then raise exception 'BAD_QUANTITY'; end if;

  select * into v_product from public.products where id = p_product_id for update;
  if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;

  if not exists (
    select 1 from public.shop_members m
     where m.shop_id = v_product.shop_id and m.profile_id = auth.uid()
  ) then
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

-- 3. Today's numbers for the المخزن tab. Owner only: it carries cost and profit.
create or replace function public.shop_stock_day(p_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_day date := (now() at time zone 'Africa/Cairo')::date;
  v_start timestamptz := v_day::timestamp at time zone 'Africa/Cairo';
  v_result jsonb;
begin
  if not exists (
    select 1 from public.shop_members m
     where m.shop_id = p_shop_id and m.profile_id = auth.uid() and m.is_owner
  ) then
    raise exception 'NOT_ALLOWED';
  end if;

  with sold as (
    select coalesce(sum(oi.quantity), 0) as qty,
           coalesce(sum(oi.line_total_cents), 0) as revenue,
           coalesce(sum(coalesce(pc.cost_cents, 0) * oi.quantity), 0) as cost
      from public.order_items oi
      join public.order_shops os on os.id = oi.order_shop_id
      join public.orders o on o.id = os.order_id
      left join public.product_costs pc on pc.product_id = oi.product_id
     where os.shop_id = p_shop_id
       and o.placed_at >= v_start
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
    'sold_count', (select qty from sold) + (select qty from counter),
    'revenue_cents', (select revenue from sold) + (select revenue from counter),
    'cost_cents', (select cost from sold) + (select cost from counter),
    'profit_cents', ((select revenue from sold) + (select revenue from counter))
                  - ((select cost from sold) + (select cost from counter)),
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
