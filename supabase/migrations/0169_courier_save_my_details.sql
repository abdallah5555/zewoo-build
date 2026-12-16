-- 0169 (مطبّقة): المندوب الجديد يكتب وسيلته وموديلها بنفسه، من غير أي توسيع لسياسات couriers.
--
-- المشكلة: couriers عليها سياستين بس — couriers_read (SELECT) وcouriers_ops_write
-- (ALL للops). مفيش سياسة بتسمح للمندوب يعدّل صفه. فالتطبيق بيعمل PATCH مباشر على
-- الجدول، PostgREST بيرجّع 204 وهو لافي صف واحد، وبيتنفّذ صفر تحديث. من غير أي خطأ.
-- دليل حي: 57884404-de8d-41c8-a389-0287531a7fc8 (0100000199) لسه
-- vehicle_model = null و details_at = null بعد ثلاث PATCHات ناجحة ظاهريًا.
--
-- الحل: دالة SECURITY DEFINER بتكتب العمودين دول بس، ومفيش توسيع لأي سياسة على
-- الجدول — يعني المندوب مايقدرش يكتب review_status ولا rating ولا capacity ولا
-- first_order_at على نفسه. وترمي استثناء لو مالمستش صف، عشان العميل مايفسرش
-- صفر صفوف على إنه نجاح (نفس الغلطة اللي بدأت المشكلة).
create or replace function public.courier_save_my_details(
    p_vehicle_type  text,
    p_vehicle_model text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_uid   uuid := auth.uid();
    v_model text := nullif(btrim(coalesce(p_vehicle_model, '')), '');
    v_rows  integer := 0;
begin
    if v_uid is null then
        raise exception 'NOT_SIGNED_IN';
    end if;

    -- نفس القيم اللي قيد couriers_vehicle_type_check بيسمح بيها، مش اللي
    -- التطبيق بيعرضها النهاردة (bicycle وmotorcycle). لو حصرناها في الاتنين،
    -- أي مندوب ops ظبّطه على car أو on_foot هيوقف في الخطوة 2 بخطأ مايقدرش
    -- يعدّيه — يعني الإصلاح يبقى أوحش من المشكلة بالنسبة له.
    if p_vehicle_type is null
       or p_vehicle_type not in ('motorcycle', 'bicycle', 'car', 'on_foot') then
        raise exception 'VEHICLE_TYPE_INVALID';
    end if;

    if v_model is not null and char_length(v_model) > 60 then
        raise exception 'VEHICLE_MODEL_TOO_LONG';
    end if;

    -- الموتوسيكل والعربية ليهم موديل؛ العجلة والمشي مالهومش.
    if p_vehicle_type in ('motorcycle', 'car') and v_model is null then
        raise exception 'VEHICLE_MODEL_REQUIRED';
    end if;
    if p_vehicle_type in ('bicycle', 'on_foot') then
        v_model := null;
    end if;

    update public.couriers
       set vehicle_type  = p_vehicle_type,
           vehicle_model = v_model,
           details_at    = now()
     where profile_id = v_uid;

    get diagnostics v_rows = row_count;
    if v_rows = 0 then
        raise exception 'NO_COURIER_ROW';
    end if;

    return jsonb_build_object('ok', true, 'vehicle_type', p_vehicle_type, 'vehicle_model', v_model);
end;
$function$;

revoke all on function public.courier_save_my_details(text, text) from public;
revoke all on function public.courier_save_my_details(text, text) from anon;
grant execute on function public.courier_save_my_details(text, text) to authenticated;
