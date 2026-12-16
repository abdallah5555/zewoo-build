-- 0245: بطاقة صاحب المحل اختيارية. المحل بيتجهز وينشر برقم متأكد، والبطاقة
-- لما تترفع والإدارة توافق بتدّي شارة «موثّق» بس.
--
-- قراره 16 ديسمبر 01:24: رقم الموبايل يتأكد = يسجّل وينشر، والبطاقة اختيارية،
-- وهدفها الوحيد شارة التوثيق. ده كان بيتعارض مع _required_documents اللي
-- بترجّع owner_id للمحل، فالشاشة كانت بتقول «ناقصك 1» والمحل ما ينفعش يكمّل.
--
-- المندوب ما بيتغيّرش: مستنداته شرط زي ما هي.
create or replace function public._required_documents(p_profile_id uuid)
returns text[]
language plpgsql
stable
security definer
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
        select coalesce(vehicle_type, 'motorcycle') into v_vehicle
          from public.couriers where profile_id = p_profile_id;
        if v_vehicle = 'bicycle' then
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
