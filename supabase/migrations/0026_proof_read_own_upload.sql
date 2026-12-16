-- The storage API inserts the row and reads it back, so the customer needs select
-- on the path they just uploaded, before any thread row points at it.
create or replace function public.can_read_proof(p_name text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (
               select 1 from public.orders o
                where o.id::text = split_part(p_name, '/', 1)
                  and o.customer_id = auth.uid())
        or exists (
               select 1
                 from public.order_proof_messages m
                 join public.orders o on o.id = m.order_id
                where m.image_path = p_name
                  and (o.customer_id = auth.uid()
                       or o.courier_id = auth.uid()
                       or public.is_ops()
                       or exists (select 1 from public.order_shops os
                                   where os.order_id = o.id and public.is_shop_member(os.shop_id))))
$$;
