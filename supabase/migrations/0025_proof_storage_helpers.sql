-- Storage policies run inside the storage schema, so the order lookup moves into
-- two small security-definer helpers instead of a subquery against public.orders.
create or replace function public.can_read_proof(p_name text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (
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

create or replace function public.can_write_proof(p_name text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (
        select 1 from public.orders o
         where o.id::text = split_part(p_name, '/', 1)
           and o.customer_id = auth.uid()
           and o.status not in ('cancelled', 'failed', 'delivered'))
$$;

grant execute on function public.can_read_proof(text) to authenticated;
grant execute on function public.can_write_proof(text) to authenticated;

drop policy if exists order_proofs_read on storage.objects;
create policy order_proofs_read on storage.objects for select to authenticated
    using (bucket_id = 'order-proofs' and public.can_read_proof(name));

drop policy if exists order_proofs_insert on storage.objects;
create policy order_proofs_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'order-proofs' and public.can_write_proof(name));
