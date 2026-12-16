-- 0082: a courier who is also a customer could order, deliver to himself and
-- then rate himself five stars, which lifts his own capacity. A rating must
-- come from the customer, never from the courier on the same order.
drop policy if exists courier_ratings_insert on public.courier_ratings;

create policy courier_ratings_insert on public.courier_ratings
  for insert to authenticated
  with check (
    customer_id = auth.uid()
    and courier_id <> auth.uid()
    and public.owns_delivered_order(order_id)
    and exists (
      select 1 from public.orders o
       where o.id = courier_ratings.order_id
         and o.courier_id = courier_ratings.courier_id)
  );
