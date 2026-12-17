-- 0309 · courier_basket بترجّع delay_minutes
--
-- التذكير لازم يبان على شاشة المندوب، مش يفضل عمود في الداتابيز. الرقم محسوب من
-- delivering_since (المرساة الثابتة)، ومش من updated_at.

CREATE OR REPLACE FUNCTION public.courier_basket(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v         jsonb;
    v_mine    boolean;
    v_stops   jsonb;
    v_lat     double precision;
    v_lng     double precision;
    v_pick_lat double precision;
    v_pick_lng double precision;
begin
    v := public.courier_basket_old(p_order_id);
    if v is null then return null; end if;

    -- بُعد المندوب عن نقطة الاستلام: الموقع بيتمسح بعد ٣٠ دقيقة سكوت.
    select cl.lat, cl.lng into v_lat, v_lng
      from public.courier_locations cl
     where cl.courier_id = auth.uid()
       and cl.seen_at > now() - interval '30 minutes';

    select coalesce(sh.lat, os.adhoc_shop_lat), coalesce(sh.lng, os.adhoc_shop_lng)
      into v_pick_lat, v_pick_lng
      from public.order_shops os
      left join public.shops sh on sh.id = os.shop_id
     where os.order_id = p_order_id
     order by os.position
     limit 1;

    if v_lat is not null and v_lng is not null
       and v_pick_lat is not null and v_pick_lng is not null then
        v := jsonb_set(v, '{km_from_courier}',
                       to_jsonb(round(public.haversine_km(v_lat, v_lng, v_pick_lat, v_pick_lng), 2)));
    else
        v := jsonb_set(v, '{km_from_courier}', 'null'::jsonb);
    end if;

    -- 0309: كم دقيقة الأوردر في الطريق — الشاشة بتكتبها للمندوب بدل ما يشوف
    -- عمود في الداتابيز. المرساة `delivering_since` مش `updated_at`.
    v := jsonb_set(v, '{delay_minutes}',
                   coalesce((select to_jsonb(greatest(0, floor(extract(epoch from (now() - o.delivering_since)) / 60)::integer))
                               from public.orders o
                              where o.id = p_order_id
                                and o.status = 'delivering'
                                and o.delivering_since is not null),
                            'null'::jsonb));

    v_mine := coalesce((v->>'mine')::boolean, false);
    if v_mine then return v; end if;

    v := jsonb_set(v, '{status}', '"placed"');
    v := jsonb_set(v, '{ready_at}', 'null');
    -- عنوان العميل مش من حقه قبل ما ياخد الأوردر.
    v := jsonb_set(v, '{dropoff}', '{}'::jsonb);

    select jsonb_agg(
             (s - 'address' - 'lat' - 'lng' - 'wallet_number')
             || jsonb_build_object('status', null, 'picked_up_at', null)
           )
      into v_stops
      from jsonb_array_elements(coalesce(v->'shops', '[]'::jsonb)) s;

    return jsonb_set(v, '{shops}', coalesce(v_stops, '[]'::jsonb));
end $function$

