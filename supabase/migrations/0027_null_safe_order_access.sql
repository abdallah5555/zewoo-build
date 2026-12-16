-- A null courier_id made the access expression null, and a null condition never
-- raises, so a courier who was not on the order could read the proof thread.
-- Both readers now treat "not proven to be allowed" as refused.
create or replace function public.order_delivery_fee_state(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_at    timestamptz;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if coalesce(v_order.customer_id = auth.uid()
                or v_order.courier_id = auth.uid()
                or public.is_ops()
                or exists (select 1 from public.order_shops os
                            where os.order_id = v_order.id and public.is_shop_member(os.shop_id)),
                false) is not true then
        raise exception 'NOT_ALLOWED';
    end if;

    select cl.created_at into v_at
      from public.cash_ledger cl
     where cl.order_id = v_order.id and cl.kind = 'courier_collected_delivery'
     limit 1;

    return jsonb_build_object(
        'delivery_fee_cents', v_order.delivery_fee_cents,
        'collected_at', v_at);
end $$;

create or replace function public.order_proof_thread(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    -- coalesce matters: a null courier_id makes the whole expression null, and a null
    -- condition never raises, which would let a stranger read the thread.
    if coalesce(v_order.customer_id = auth.uid()
                or v_order.courier_id = auth.uid()
                or public.is_ops()
                or exists (select 1 from public.order_shops os
                            where os.order_id = v_order.id and public.is_shop_member(os.shop_id)),
                false) is not true then
        raise exception 'NOT_ALLOWED';
    end if;

    return coalesce((
        select jsonb_agg(jsonb_build_object(
                   'id', m.id,
                   'order_shop_id', m.order_shop_id,
                   'author_role', m.author_role,
                   'body', m.body,
                   'image_path', m.image_path,
                   'created_at', m.created_at) order by m.created_at)
          from public.order_proof_messages m
         where m.order_id = v_order.id), '[]'::jsonb);
end $$;
