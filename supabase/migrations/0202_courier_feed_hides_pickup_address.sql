-- تصحيح: العنوان كان بيوصل للمندوب من الأول، لكن بالعكس — كان بيوصل **قبل** ما
-- ياخد الأوردر. courier_basket_old بترجع لكل وقفة عنوان المحل (وبتفضّل
-- shop_private)، وcourier_basket بتنضّف الأوردر اللي مش بتاعه (status،
-- picked_up_at) وبتسيب العنوان. وقايمة الباسكتس المفتوحة بتنادي courier_basket
-- على كل أوردر قابل للاستلام، فمعنى ده إن أي مندوب بيشوف عنوان باب أي مطبخ بيت
-- قبل ما ياخد حاجة.
--
-- القاعدة: العنوان الكامل (والإحداثيات) بيوصلوا للمندوب اللي شايل الأوردر بس.
-- الاسم واللوجو والتليفون بيفضلوا زي ما هم قبل الاستلام.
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

    select jsonb_agg(
             (s - 'address' - 'lat' - 'lng')
             || jsonb_build_object('status', null, 'picked_up_at', null)
           )
      into v_stops
      from jsonb_array_elements(coalesce(v->'shops', '[]'::jsonb)) s;

    return jsonb_set(v, '{shops}', coalesce(v_stops, '[]'::jsonb));
end $function$;

-- 0201 بقت زيادة: courier_basket_old بتعمل نفس الشغل من الأول.
drop function if exists public.courier_pickup_addresses(uuid[]);
