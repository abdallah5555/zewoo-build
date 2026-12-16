-- ٠١٧١ — الأوراق اللي المندوب بيسلّمها، ورقم اللوحة، وبوابة المحلات.
--
-- ١. المندوب على موتوسيكل: اتناشر صورة في أربع أقسام (البطاقة، الرخص،
--    الموتوسيكل، الصورة الشخصية). اللي كانوا مطلوبين قبل كده صورتين للرخص
--    (صورة واحدة لكل رخصة) بيتشالوا من البوابة، لكن صفوفهم اللي على الملف
--    بتفضل زي ما هي — التاريخ ما بيتمسحش.
-- ٢. المندوب على عجلة: تلات صور (البطاقة وش وضهر + صورة شخصية) زي ما هي.
-- ٣. رقم اللوحة: عمود واحد على couriers، وباراميتر اختياري في دالة الحفظ،
--    ومش إجباري في الحفظ نفسه — الإجبار في البوابة، وده بيخلي أي عميل قديم
--    (نسخة من غير الخانة) يفضل شغال.
-- ٤. المحلات: بطاقة صاحب المحل بس. رخصة المحل بتطلع من البوابة، وواجهة المحل
--    اختيارية ومش داخلة البوابة من الأساس.
--
-- مفيش أي محل ولا مندوب مقبول في القاعدة، فمفيش استثناء ولا مسار انتقال.
-- اللي عنده حساب دلوقتي هيتطلب منه الجديد زي أي حد.

-- الملف بيتنفّذ كـquery واحد، فالمشغّل بيلفّه في transaction بنفسه؛ begin/commit صريحين
-- بيترفضوا على الـendpoint. عشان الملف يبقى قابل للتنفيذ زي ما هو، مفيش wrapper هنا.

-- ١. رقم اللوحة
alter table public.couriers
  add column if not exists plate_number text;

comment on column public.couriers.plate_number is
  'رقم لوحة الموتوسيكل زي ما المندوب كتبه. بيتقارن بصورة اللوحة في المراجعة، ومش بيتقارن آلياً بأي صورة.';

alter table public.couriers
  drop constraint if exists couriers_plate_number_len;
alter table public.couriers
  add constraint couriers_plate_number_len
  check (plate_number is null or char_length(plate_number) between 1 and 20);

-- ٢. الحفظ: نفس الدالة، بباراميتر زيادة اختياري
--
-- النسخة القديمة (باراميترين) بتتشال الأول. create or replace بسجنتشر مختلفة
-- بتنشئ overload جديد وبتسيب القديم شغال، فيبقى عندنا دالتين بنفس الاسم واحدة
-- بتكتب اللوحة وواحدة لأ — وده بالظبط مصدرين للحقيقة. النداء بالباراميترين
-- بيفضل شغال بعد الشيل لأن التالت له default.
drop function if exists public.courier_save_my_details(text, text);

create or replace function public.courier_save_my_details(
    p_vehicle_type text,
    p_vehicle_model text default null,
    p_plate_number text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
           plate_number  = coalesce(v_plate, plate_number),
           details_at    = now()
     where profile_id = v_uid;

    get diagnostics v_rows = row_count;
    if v_rows = 0 then
        raise exception 'NO_COURIER_ROW';
    end if;

    return jsonb_build_object('ok', true, 'vehicle_type', p_vehicle_type,
                              'vehicle_model', v_model, 'plate_number', v_plate);
end;
$function$;

-- الدالة الجديدة بسجنتشر جديدة، فبتاخد صلاحيات public الافتراضية (execute للكل).
-- لازم نفس قاعدة 0169: مفيش anon، والauthenticated بس.
revoke all on function public.courier_save_my_details(text, text, text) from public;
revoke all on function public.courier_save_my_details(text, text, text) from anon;
grant execute on function public.courier_save_my_details(text, text, text) to authenticated;

-- ٣. البوابة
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

    if v_role = 'shop' then
        -- رخصة المحل وواجهة المحل بره البوابة: بطاقة صاحب المحل بس.
        return array['owner_id'];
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

-- ٤. مراجعة الإدارة: رقم اللوحة لازم يوصل للمراجع مع صورته.
--    نفس الدالة اللي شغالة النهاردة، بزيادة عمود واحد في استعلام المناديب.
--    مفيش أي تغيير تاني في شكلها.
CREATE OR REPLACE FUNCTION public.ops_review_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    v_result jsonb;
begin
    if not public.is_ops() then
        raise exception 'NOT_OPS';
    end if;

    select jsonb_build_object(
        'shops', coalesce((
            select jsonb_agg(row_to_json(x) order by x.created_at)
            from (
                select s.id, s.name, s.category, s.review_status, s.review_note, s.created_at,
                       s.phone, s.address_text, s.wallet_number,
                       p.id as profile_id, p.full_name, p.phone as owner_phone, p.number_confirmed,
                       p.number_proven_by, p.number_confirmed_at,
                       cb.full_name as confirmed_by_name,
                       public._required_documents(p.id) as required,
                       (select coalesce(jsonb_agg(jsonb_build_object(
                                   'id', d.id, 'kind', d.kind, 'status', d.review_status,
                                   'path', d.storage_path, 'note', d.review_note,
                                   'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.shops s
                  join public.shop_members m on m.shop_id = s.id
                  join public.profiles p on p.id = m.profile_id
                  left join public.profiles cb on cb.id = p.number_confirmed_by
                 where s.review_status <> 'approved'
                    or exists (select 1 from public.documents d
                                where d.profile_id = p.id
                                  and d.review_status = 'pending'
                                  and d.storage_path <> 'declined')
            ) x
        ), '[]'::jsonb),
        'couriers', coalesce((
            select jsonb_agg(row_to_json(y) order by y.created_at)
            from (
                select c.profile_id, c.vehicle_type, c.vehicle_model, c.plate_number, c.review_status, c.review_note, c.created_at,
                       p.full_name, p.phone as owner_phone, p.number_confirmed,
                       p.number_proven_by, p.number_confirmed_at,
                       cb.full_name as confirmed_by_name,
                       public._required_documents(p.id) as required,
                       (select coalesce(jsonb_agg(jsonb_build_object(
                                   'id', d.id, 'kind', d.kind, 'status', d.review_status,
                                   'path', d.storage_path, 'note', d.review_note,
                                   'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.couriers c
                  join public.profiles p on p.id = c.profile_id
                  left join public.profiles cb on cb.id = p.number_confirmed_by
                 where c.review_status <> 'approved'
                    or exists (select 1 from public.documents d
                                where d.profile_id = p.id
                                  and d.review_status = 'pending'
                                  and d.storage_path <> 'declined')
            ) y
        ), '[]'::jsonb),
        'resets', coalesce((
            select jsonb_agg(row_to_json(g) order by g.latest desc)
            from (
                select phone, count(*) as count, max(created_at) as latest, max(note) as note
                  from public.password_reset_requests
                 where status = 'open'
                 group by phone
            ) g
        ), '[]'::jsonb)
    ) into v_result;

    return v_result;
end;
$function$

