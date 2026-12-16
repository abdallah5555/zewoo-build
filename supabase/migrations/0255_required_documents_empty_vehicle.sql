-- المندوب اللي ما اختارش مركبة ما يتطلبش منه ورق موتوسيكل.
--
-- كان: coalesce(vehicle_type, 'motorcycle') — يعني أي مندوب مركبته فاضية بيتعامل
-- كموتوسيكل، ويطلب منه 12 مستند (رخصة قيادة، رخصة موتوسيكل، 5 صور للموتوسيكل...).
-- الاختيار «معنديش» كان بيقفل الطلب على ورق مش من حقه.
--
-- بقى: مركبة فاضية = زي العجلة بالظبط: 3 مستندات أساسية بس.
-- ده ما بيغيّرش حاجة للمندوب اللي مختار موتوسيكل أو عجلة بالفعل.
-- الإصلاح الجذري (إن الاختيار يبقى إجباري في التسجيل) بند في القايمة.

create or replace function public._required_documents(p_profile_id uuid)
returns text[]
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role    text;
    v_vehicle text;
begin
    select role into v_role from public.profiles where id = p_profile_id;

    if v_role in ('shop', 'cook') then
        -- مفيش مستند إجباري على المحل. البطاقة اختيارية وبتدّي شارة توثيق بس.
        return array[]::text[];
    elsif v_role = 'courier' then
        select vehicle_type into v_vehicle
          from public.couriers where profile_id = p_profile_id;
        -- فاضي أو عجلة: الأساسيات بس. ما ينفعش نفترض موتوسيكل على حد ما قالش.
        if v_vehicle is null or v_vehicle = '' or v_vehicle = 'bicycle' then
            return array['personal_photo', 'national_id_front', 'national_id_back'];
        end if;
        return array['national_id_front', 'national_id_back',
                     'driving_licence_front', 'driving_licence_back',
                     'motorcycle_licence_front', 'motorcycle_licence_back',
                     'bike_plate', 'bike_front', 'bike_back', 'bike_right', 'bike_left',
                     'personal_photo'];
    else
        select vehicle_type into v_vehicle
          from public.couriers where profile_id = p_profile_id;
        if v_vehicle = 'bicycle' then
            return array['personal_photo', 'national_id_front', 'national_id_back'];
        elsif v_vehicle is not null then
            return array['national_id_front', 'national_id_back',
                         'driving_licence_front', 'driving_licence_back',
                         'motorcycle_licence_front', 'motorcycle_licence_back',
                         'bike_plate', 'bike_front', 'bike_back', 'bike_right', 'bike_left',
                         'personal_photo'];
        end if;
    end if;

    return array[]::text[];
end;
$function$;
