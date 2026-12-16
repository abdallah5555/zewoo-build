-- 0172: لو المندوب حوّل لعجلة، اللوحة بتتشال من صفه.
--
-- 0171 كانت بتعمل plate_number = coalesce(v_plate, plate_number) وv_plate
-- بيتصفّر للعجلة، فالنتيجة إن اللوحة القديمة تفضل مكتوبة على مندوب عجلة. ده
-- كلام في الداتابيز مش صح. الـcoalesce بيفضل شغال في حالة الموتوسيكل عشان نداء
-- قديم من غير لوحة ما يمسحش اللي متسجل. تغيير سطر واحد، والباقي زي ما هو.

CREATE OR REPLACE FUNCTION public.courier_save_my_details(p_vehicle_type text, p_vehicle_model text DEFAULT NULL::text, p_plate_number text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid   uuid := auth.uid();
    v_model text := nullif(btrim(coalesce(p_vehicle_model, '')), '');
    v_plate text := nullif(btrim(coalesce(p_plate_number, '')), '');
    v_rows  integer := 0;
begin
    if v_uid is null then
        raise exception 'NOT_SIGNED_IN';
    end if;

    if p_vehicle_type is null
       or p_vehicle_type not in ('motorcycle', 'bicycle', 'car', 'on_foot') then
        raise exception 'VEHICLE_TYPE_INVALID';
    end if;

    if v_model is not null and char_length(v_model) > 60 then
        raise exception 'VEHICLE_MODEL_TOO_LONG';
    end if;

    if v_plate is not null and char_length(v_plate) > 20 then
        raise exception 'PLATE_TOO_LONG';
    end if;

    if p_vehicle_type in ('motorcycle', 'car') and v_model is null then
        raise exception 'VEHICLE_MODEL_REQUIRED';
    end if;
    if p_vehicle_type in ('bicycle', 'on_foot') then
        v_model := null;
        v_plate := null;
    end if;

    update public.couriers
       set vehicle_type  = p_vehicle_type,
           vehicle_model = v_model,
           -- العجلة والمشي مالهمش لوحة. القيمة القديمة بتتشال بدل ما تفضل
           -- مكتوبة على مندوب عجلة، والـcoalesce بيفضل للموتوسيكل عشان نداء
           -- قديم من غير اللوحة ما يمسحش اللي متسجل.
           plate_number  = case when p_vehicle_type in ('bicycle', 'on_foot') then null
                                else coalesce(v_plate, plate_number) end,
           details_at    = now()
     where profile_id = v_uid;

    get diagnostics v_rows = row_count;
    if v_rows = 0 then
        raise exception 'NO_COURIER_ROW';
    end if;

    return jsonb_build_object('ok', true, 'vehicle_type', p_vehicle_type,
                              'vehicle_model', v_model, 'plate_number', v_plate);
end;
$function$

