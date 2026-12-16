-- 0211: بيانات المندوب المكتوبة — الاسم بحتّين، رقم البطاقة، وأرقام الرخص
-- وتواريخ انتهائها.
--
-- ليه جدول منفصل مش أعمدة على couriers: سياسة القراءة على couriers بتسمح
-- لأي حد «can_see_profile» يشوف الصف — يعني عميل ممكن يقرا صف المندوب اللي
-- بيوصّله. رقم البطاقة ورقم الرخصة مش حاجة عميل يشوفها. فالجدول ده ليه سياسة
-- قراءة واحدة: صاحبه أو الأوبس، ومفيش كتابة مباشرة من العميل خالص.
create table if not exists public.courier_identity (
    profile_id              uuid primary key references public.profiles(id) on delete cascade,
    first_name              text,
    last_name               text,
    national_id_number      text,
    driving_licence_number  text,
    driving_licence_expiry  date,
    motorcycle_licence_number text,
    motorcycle_licence_expiry date,
    updated_at              timestamptz not null default now()
);

alter table public.courier_identity enable row level security;
revoke all on public.courier_identity from anon;
revoke all on public.courier_identity from public;
revoke insert, update, delete on public.courier_identity from authenticated;
grant select on public.courier_identity to authenticated;

drop policy if exists courier_identity_read on public.courier_identity;
create policy courier_identity_read on public.courier_identity
  for select to authenticated
  using (profile_id = auth.uid() or public.is_ops());

-- الكتابة من هنا بس. المندوب بيكتب بياناته، والأوبس ما بيكتبش.
create or replace function public.courier_save_my_identity(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid   uuid := auth.uid();
    v_first text := nullif(btrim(coalesce(p ->> 'first_name', '')), '');
    v_last  text := nullif(btrim(coalesce(p ->> 'last_name', '')), '');
    v_nid   text := nullif(regexp_replace(coalesce(p ->> 'national_id_number', ''), '\s', '', 'g'), '');
    v_dln   text := nullif(btrim(coalesce(p ->> 'driving_licence_number', '')), '');
    v_dle   date := nullif(btrim(coalesce(p ->> 'driving_licence_expiry', '')), '')::date;
    v_mln   text := nullif(btrim(coalesce(p ->> 'motorcycle_licence_number', '')), '');
    v_mle   date := nullif(btrim(coalesce(p ->> 'motorcycle_licence_expiry', '')), '')::date;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;
    if not exists (select 1 from public.couriers where profile_id = v_uid) then
        raise exception 'NO_COURIER_ROW';
    end if;

    -- الاسم: حاجتين مكتوبين، مش كلمة واحدة. ده اللي بيتقال للعميل على الباب.
    if v_first is null or v_last is null then raise exception 'NAME_REQUIRED'; end if;
    if char_length(v_first) < 2 or char_length(v_first) > 40 then raise exception 'FIRST_NAME_LENGTH'; end if;
    if char_length(v_last) < 2 or char_length(v_last) > 40 then raise exception 'LAST_NAME_LENGTH'; end if;

    -- رقم البطاقة المصري ١٤ رقم. بنرفض غير كده بدل ما نخزّن رقم غلط.
    if v_nid is not null and v_nid !~ '^[0-9]{14}$' then raise exception 'NATIONAL_ID_FORMAT'; end if;

    if v_dln is not null and char_length(v_dln) > 40 then raise exception 'DRIVING_LICENCE_TOO_LONG'; end if;
    if v_mln is not null and char_length(v_mln) > 40 then raise exception 'MOTORCYCLE_LICENCE_TOO_LONG'; end if;

    insert into public.courier_identity as ci (
        profile_id, first_name, last_name, national_id_number,
        driving_licence_number, driving_licence_expiry,
        motorcycle_licence_number, motorcycle_licence_expiry, updated_at)
    values (v_uid, v_first, v_last, v_nid, v_dln, v_dle, v_mln, v_mle, now())
    on conflict (profile_id) do update
       set first_name = excluded.first_name,
           last_name = excluded.last_name,
           national_id_number = excluded.national_id_number,
           driving_licence_number = excluded.driving_licence_number,
           driving_licence_expiry = excluded.driving_licence_expiry,
           motorcycle_licence_number = excluded.motorcycle_licence_number,
           motorcycle_licence_expiry = excluded.motorcycle_licence_expiry,
           updated_at = now();

    return jsonb_build_object('ok', true, 'first_name', v_first, 'last_name', v_last,
                              'national_id_number', v_nid,
                              'driving_licence_number', v_dln, 'driving_licence_expiry', v_dle,
                              'motorcycle_licence_number', v_mln, 'motorcycle_licence_expiry', v_mle);
end $function$;

revoke all on function public.courier_save_my_identity(jsonb) from public;
grant execute on function public.courier_save_my_identity(jsonb) to authenticated;

-- الشاشة بتحتاج بياناتها هي عشان تعبّي الحقول من غير ما تطلبها تاني.
create or replace function public.my_courier_application()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
    v_id  uuid := auth.uid();
    v_app public.courier_applications;
    v_role text;
    v_vehicle text;
    v_identity jsonb;
begin
    if v_id is null then raise exception 'NOT_SIGNED_IN'; end if;

    select role into v_role from public.profiles where id = v_id;
    select vehicle_type into v_vehicle from public.couriers where profile_id = v_id;

    select * into v_app
      from public.courier_applications
     where profile_id = v_id
     order by created_at desc limit 1;

    select to_jsonb(ci) - 'profile_id' - 'updated_at' into v_identity
      from public.courier_identity ci where ci.profile_id = v_id;

    return jsonb_build_object(
        'status', coalesce(v_app.status, 'none'),
        'id', v_app.id,
        'vehicle_type', coalesce(v_app.vehicle_type, v_vehicle),
        'area', v_app.area,
        'note', v_app.note,
        'submitted_at', v_app.submitted_at,
        'decided_at', v_app.decided_at,
        'role', v_role,
        'is_courier', (v_role = 'courier'),
        'number_confirmed', (select number_confirmed from public.profiles where id = v_id),
        'required', to_jsonb(public._required_documents(v_id)),
        'missing', to_jsonb(public.my_missing_documents()),
        'identity', coalesce(v_identity, '{}'::jsonb)
    );
end $function$;
