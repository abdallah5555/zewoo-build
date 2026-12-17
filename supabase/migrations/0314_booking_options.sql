-- 0314 · العميل يشوف أوقات الحجز ورقم التحويل بتاع الأوردر بتاعه
--
-- رقم محفظة المطبخ مش مقروء من `shops` للعملاء (خصوصية). العميل صاحب الأوردر
-- محتاج يشوفه عشان يحوّل عليه — وده بيتحقق من ملكية الأوردر، مش من الجدول.

create or replace function public.order_booking_options(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
    v_order public.orders;
    v_shop  public.shops;
    v_slots jsonb;
begin
    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id <> auth.uid() and public.my_role() <> 'ops' then
        raise exception 'NOT_YOUR_ORDER';
    end if;

    select s.* into v_shop
      from public.order_shops os join public.shops s on s.id = os.shop_id
     where os.order_id = p_order_id
     order by os.position
     limit 1;

    if v_shop.id is not null then
        select coalesce(jsonb_agg(jsonb_build_object(
                 'slot_id', sl.id,
                 'day', sl.day,
                 'from_time', to_char(sl.from_time, 'HH24:MI'),
                 'to_time', to_char(sl.to_time, 'HH24:MI'),
                 'capacity', sl.capacity,
                 'taken', public.slot_taken(sl.id),
                 'left', greatest(0, sl.capacity - public.slot_taken(sl.id))
               ) order by sl.day, sl.from_time), '[]'::jsonb)
          into v_slots
          from public.shop_slots sl
         where sl.shop_id = v_shop.id
           and sl.is_open
           and sl.day >= current_date;
    else
        v_slots := '[]'::jsonb;
    end if;

    return jsonb_build_object(
        'shop_id', v_shop.id,
        'shop_name', v_shop.name,
        'seller_kind', v_shop.seller_kind,
        'wallet_number', v_shop.wallet_number,
        'scheduled_for', v_order.scheduled_for,
        'schedule_slot_id', v_order.schedule_slot_id,
        'transfer_state', v_order.transfer_state,
        'slots', v_slots);
end $function$;

revoke all on function public.order_booking_options(uuid) from public;
grant execute on function public.order_booking_options(uuid) to authenticated;
