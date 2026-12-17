-- 0299 — بُعد المندوب عن نقطة الاستلام، و«مش معروفة» بدل صفر
-- courier_basket كان بيوري مسافة المشوار (محل→عميل) اللي مش بتقول للمندوب
-- هو بعيد عن الاستلام قد إيه. دلوقتي بترجّع km_from_courier من آخر موقع
-- معروف (٣٠ دقيقة سكوت كحد أقصى)، وnull لو الموقع أو نقطة الاستلام مش معروفين
-- — عشان الشاشة تقول «المسافة مش معروفة» بدل ٠٫٠ اللي بتكدب.
begin;

create or replace function public.courier_basket(p_order_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path = 'public', 'pg_temp'
as $fn$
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
end $fn$;

commit;
