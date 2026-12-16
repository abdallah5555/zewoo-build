-- نفس التسريب اللي اتقفل لعنوان المحل، بس للعميل: تفاصيل الباسكت اللي لسه
-- محدش خده كانت بترجع عنوان توصيل العميل وإحداثياته لأي مندوب في القايمة
-- المفتوحة. باب محل ده عنوان شغل؛ باب عميل ده بيت ناس.
--
-- القاعدة: عنوان التوصيل (وإحداثياته وملاحظاته) بيوصل للمندوب اللي شايل
-- الأوردر بس. قبل كده بيرجع من غيرهم.
create or replace function public.courier_basket(p_order_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v       jsonb;
    v_mine  boolean;
    v_stops jsonb;
begin
    v := public.courier_basket_old(p_order_id);
    if v is null then return null; end if;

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
end $function$;
