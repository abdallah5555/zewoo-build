-- 0051: المندوب يرفع صورة الطرد بنفسه.
begin;
create or replace function public.can_write_proof(p_name text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (
        select 1 from public.orders o
         where o.id::text = split_part(p_name, '/', 1)
           and o.status not in ('cancelled', 'failed', 'delivered')
           and (
                o.customer_id = auth.uid()
                or (o.courier_id = auth.uid() and o.kind in ('parcel', 'buy_for_me'))
           )
    )
$$;

create or replace function public.can_read_proof(p_name text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (
        select 1
          from public.orders o
         where o.id::text = split_part(p_name, '/', 1)
           and (o.customer_id = auth.uid()
                or o.courier_id = auth.uid()
                or public.is_ops()
                or exists (select 1 from public.order_shops os
                            where os.order_id = o.id and public.is_shop_member(os.shop_id)))
           and (
                exists (select 1 from public.order_proof_messages m
                         where m.order_id = o.id and m.image_path = p_name)
                or o.parcel_photo_path = p_name
           )
    )
$$;

grant execute on function public.can_write_proof(text) to authenticated;
grant execute on function public.can_read_proof(text) to authenticated;
notify pgrst, 'reload schema';
commit;
