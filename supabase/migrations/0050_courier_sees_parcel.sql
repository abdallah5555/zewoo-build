-- 0050: المندوب يشوف وصف الطرد في السلة.
begin;
create or replace function public.courier_basket_old(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_mine  boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    v_mine := coalesce(v_order.courier_id = auth.uid(), false);
    if not v_mine and v_order.status not in ('placed', 'confirmed', 'ready') then
        raise exception 'ORDER_NOT_AVAILABLE';
    end if;

    return jsonb_build_object(
        'order_id', v_order.id,
        'code', v_order.code,
        'status', v_order.status,
        'kind', v_order.kind,
        'mine', v_mine,
        'shops_count', v_order.shops_count,
        'straight_km', v_order.straight_km,
        'chargeable_km', v_order.chargeable_km,
        'delivery_fee_cents', v_order.delivery_fee_cents,
        'addon_cents', coalesce((v_order.fee_rule ->> 'addon_cents')::integer, 0),
        'basket_total_cents', v_order.basket_total_cents,
        'total_cents', v_order.total_cents,
        'payment_mode', v_order.payment_mode,
        'parcel_description', v_order.parcel_description,
        'parcel_photo_path', v_order.parcel_photo_path,
        'parcel_confirmed_at', v_order.parcel_confirmed_at,
        'cash_basket_cents', case when v_order.payment_mode = 'cash'
                                  then v_order.basket_total_cents else 0 end,
        'ready_at', v_order.ready_at,
        'assigned_at', v_order.assigned_at,
        'dropoff', jsonb_build_object(
            'address', v_order.delivery_address_text,
            'lat', v_order.delivery_lat,
            'lng', v_order.delivery_lng,
            'notes', v_order.delivery_notes),
        'shops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_shop_id', os.id,
                       'shop_id', s.id,
                       'position', os.position,
                       'name', coalesce(s.name, os.adhoc_shop_name),
                       'address', coalesce(s.address_text, os.adhoc_shop_address),
                       'phone', coalesce(s.phone, os.adhoc_shop_phone),
                       'lat', coalesce(s.lat, os.adhoc_shop_lat),
                       'lng', coalesce(s.lng, os.adhoc_shop_lng),
                       'status', os.status,
                       'subtotal_cents', os.subtotal_cents,
                       'payment_method', os.payment_method,
                       'payment_status', os.payment_status,
                       'wallet_number', os.wallet_number_snapshot,
                       'picked_up_at', os.picked_up_at,
                       'items', coalesce((
                           select jsonb_agg(jsonb_build_object(
                                      'name', oi.name,
                                      'quantity', oi.quantity,
                                      'line_total_cents', oi.line_total_cents,
                                      'note', oi.note) order by oi.created_at)
                             from public.order_items oi
                            where oi.order_shop_id = os.id), '[]'::jsonb))
                   order by os.position)
              from public.order_shops os
              left join public.shops s on s.id = os.shop_id
             where os.order_id = v_order.id
               and os.status not in ('dropped', 'rejected')), '[]'::jsonb));
end $$;

revoke all on function public.courier_basket_old(uuid) from public;
notify pgrst, 'reload schema';
commit;
