-- 0066 — the admin order list has to show where an order came from.
--
-- WhatsApp orders are ordinary orders with source = 'whatsapp'. Nothing else
-- about them differs: same tables, same dispatch, same cash flow. The only thing
-- missing was that the admin list could not tell them apart.
--
-- ops_orders() gains a source column. Return type changes, so it is dropped and
-- rebuilt; the signature and the grants stay the same.

drop function if exists public.ops_orders(text, text, integer);

create or replace function public.ops_orders(p_status text default null, p_search text default null, p_limit integer default 200)
returns table(id uuid, code text, status text, kind text, customer_name text, customer_phone text,
              courier_name text, courier_phone text, shops text, items_count integer,
              basket_total_cents integer, delivery_fee_cents integer, total_cents integer,
              payment_mode text, needs_help boolean, source text,
              created_at timestamp with time zone, delivered_at timestamp with time zone)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
           o.payment_mode, o.needs_help, o.source, o.created_at, o.delivered_at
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
end $function$;

revoke all on function public.ops_orders(text, text, integer) from public;
grant execute on function public.ops_orders(text, text, integer) to authenticated;
