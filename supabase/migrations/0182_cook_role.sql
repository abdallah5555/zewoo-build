-- 0182: دور «مطبخ بيتي» — الحساب، وإنشاء المطبخ، والبوابة، وحالة المراجعة.
--
-- شرط ثابت قبل أي سطر هنا: عنوان البيت ما ينفعش يبقى مقروء لأي حساب مسجل.
-- 0175 نقل العنوان والنقطة والتليفون لـshop_private، و0180 سحب قراءة
-- address_text وphone وwallet_number من authenticated وanon، و0176 حط تريجر
-- بيرفض أي عنوان شارع في الصف العام لمطبخ بيتي. الدور الجديد ما بيفتحش أي
-- باب منهم: صف المطبخ العام فيه اسم المنطقة بس، والعنوان الكامل والنقطة
-- والتليفون في shop_private — صاحب المطبخ بيقراهم من my_shop_private()،
-- والمندوب من courier_basket، والأوبس من شاشاتهم.
--
-- اللي بيتغير:
--   ١. profiles.role بيقبل 'cook'.
--   ٢. create_my_profile بيقبل 'cook'.
--   ٣. create_my_shop: الطبّاخة بتعمل مطبخها من نفس الدالة اللي المحل بيعمل
--      بيها محله. النوع بيتحدد من الدور (home_kitchen) مش من الكلاينت، عشان
--      ما يبقاش فيه طريق ينسى يبعته. والعنوان بيروح للخاص في نفس الحركة.
--   ٤. _required_documents: مطبخ بيتي مطلوب منه بطاقة صاحبه بس — مفيش رخصة
--      محل، لأن مفيش محل.
--   ٥. submit_my_application وmy_review_state: 'cook' بيتعامل زي 'shop'
--      بالظبط (نفس صف المطبخ، نفس البوابة، نفس can_work).
--   ٦. سياسة shops_insert بتقبل 'cook' (المسار الحقيقي هو create_my_shop،
--      بس السياسة تقول نفس الحقيقة).
--   ٧. my_shop_private بترجّع wallet_number: 0180 سحبتها من الصف العام،
--      والطبّاخة لازم تشوف الرقم اللي بتتقبض عليه.
--
-- مش جزء من الميجريشن ده، ومحتاج قرار: ops_review_queue بيقرا s.address_text
-- وs.phone وs.wallet_number من الصف العام. لمطبخ بيتي دول اسم المنطقة وnull.
-- لو الأوبس محتاجين يشوفوا العنوان الحقيقي وقت المراجعة، ده تعديل في
-- ops_review_queue/ops_shops يقرا من shop_private، ومش شرط لتشغيل الدور.

-- المشغّل بيلفّ الاستعلام في transaction بنفسه؛ begin/commit صريحين بيترفضوا (42601).

-- ============================================================
-- ١. الدور
-- ============================================================
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
    add constraint profiles_role_check
    check (role = any (array['customer'::text, 'shop'::text, 'cook'::text,
                              'courier'::text, 'ops'::text, 'captain'::text]));

-- ============================================================
-- ٢. إنشاء البروفايل (نسخة 0040 + 'cook')
-- ============================================================
create or replace function public.create_my_profile(p_role text, p_full_name text default null)
returns public.profiles
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_id      uuid := auth.uid();
    v_email   text;
    v_phone   text;
    v_profile public.profiles;
begin
    if v_id is null then
        raise exception 'NOT_AUTHENTICATED';
    end if;
    if p_role is null or p_role not in ('customer', 'shop', 'cook', 'courier') then
        raise exception 'ROLE_NOT_ALLOWED';
    end if;
    if exists (select 1 from public.profiles where id = v_id) then
        raise exception 'PROFILE_EXISTS';
    end if;

    select u.email into v_email from auth.users u where u.id = v_id;
    v_phone := public.normalize_phone(
        case
            when v_email ~ '^p[0-9]{10,15}@phone\.delivery\.app$'
                then substring(v_email from '^p([0-9]{10,15})@')
            else null
        end);

    begin
        insert into public.profiles (id, role, full_name, phone)
        values (v_id, p_role, nullif(btrim(coalesce(p_full_name, '')), ''), v_phone)
        returning * into v_profile;
    exception
        when unique_violation then
            insert into public.profiles (id, role, full_name)
            values (v_id, p_role, nullif(btrim(coalesce(p_full_name, '')), ''))
            returning * into v_profile;
    end;

    return v_profile;
end $$;

revoke all on function public.create_my_profile(text, text) from public;
grant execute on function public.create_my_profile(text, text) to authenticated;

-- ============================================================
-- ٣. إنشاء المحل/المطبخ (نسخة 0126 + مسار مطبخ البيت)
-- ============================================================
create or replace function public.create_my_shop(p_name text, p_address_text text, p_lat double precision, p_lng double precision, p_phone text DEFAULT NULL::text, p_prep_minutes integer DEFAULT 15, p_wallet_number text DEFAULT NULL::text, p_external_url text DEFAULT NULL::text, p_logo_url text DEFAULT NULL::text)
returns public.shops
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_me      uuid := auth.uid();
    v_role    text;
    v_zone    public.zones;
    v_shop    public.shops;
    v_kitchen boolean;
    v_area    text;
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;

    v_role := public.my_role();
    if v_role not in ('shop', 'cook', 'ops') then raise exception 'ONLY_SHOPS_CAN_OPEN'; end if;
    if p_name is null or length(btrim(p_name)) < 2 then raise exception 'NAME_REQUIRED'; end if;
    if p_address_text is null or length(btrim(p_address_text)) < 5 then raise exception 'ADDRESS_REQUIRED'; end if;
    if p_lat is null or p_lng is null then raise exception 'LOCATION_REQUIRED'; end if;
    if exists (select 1 from public.shop_members where profile_id = v_me) then
        raise exception 'ALREADY_HAS_SHOP';
    end if;

    select z.* into v_zone
      from public.zones z
     where z.is_active
       and public.point_in_zone(z.id, p_lat, p_lng)
     order by z.created_at
     limit 1;
    if not found then raise exception 'OUTSIDE_ZONE'; end if;

    -- النوع من الدور، مش من الكلاينت: الطبّاخة ما تقدرش تفتح مطبخها كمطعم،
    -- والمحل ما يفتحش محل بيته.
    v_kitchen := (v_role = 'cook');
    v_area    := public._shop_area_label(v_zone.id);

    insert into public.shops (zone_id, name, logo_url, phone, address_text, lat, lng,
                              prep_minutes, wallet_number, external_url, seller_kind)
    values (v_zone.id,
            btrim(p_name),
            nullif(btrim(coalesce(p_logo_url, '')), ''),
            -- مطبخ بيتي: تليفونه ما بيظهرش في الصف العام.
            case when v_kitchen then null else nullif(btrim(coalesce(p_phone, '')), '') end,
            -- مطبخ بيتي: الصف العام بياخد اسم المنطقة. العنوان الحقيقي تحت،
            -- في shop_private. التريجر من 0176 بيرفض غير كده.
            case when v_kitchen then v_area else btrim(p_address_text) end,
            p_lat, p_lng,
            least(greatest(coalesce(p_prep_minutes, 15), 0), 240),
            nullif(btrim(coalesce(p_wallet_number, '')), ''),
            nullif(btrim(coalesce(p_external_url, '')), ''),
            case when v_kitchen then 'home_kitchen' else 'restaurant' end)
    returning * into v_shop;

    if v_kitchen then
        insert into public.shop_private (shop_id, address_text, lat, lng, phone)
        values (v_shop.id, btrim(p_address_text), p_lat, p_lng,
                nullif(btrim(coalesce(p_phone, '')), ''))
        on conflict (shop_id) do update
           set address_text = excluded.address_text,
               lat          = excluded.lat,
               lng          = excluded.lng,
               phone        = excluded.phone,
               updated_at   = now();
    end if;

    insert into public.shop_members (shop_id, profile_id, is_owner, role)
    values (v_shop.id, v_me, true, 'owner');

    return v_shop;
end $function$;

revoke all on function public.create_my_shop(text, text, double precision, double precision, text, integer, text, text, text) from public;
grant execute on function public.create_my_shop(text, text, double precision, double precision, text, integer, text, text, text) to authenticated;

-- ============================================================
-- ٤. الورق المطلوب (نسخة 0171 + 'cook')
-- ============================================================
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
        -- رخصة المحل وواجهة المحل بره البوابة: بطاقة صاحب المحل بس.
        -- مطبخ بيتي مالهاش رخصة محل أصلاً، فبطاقتها هي المطلوب.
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

-- ============================================================
-- ٥. التقديم للمراجعة (نسخة 0012 + 'cook')
-- ============================================================
create or replace function public.submit_my_application()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_role text;
    v_details timestamptz;
    v_missing text[];
begin
    select role into v_role from public.profiles where id = auth.uid();

    if v_role in ('shop', 'cook') then
        select details_at into v_details
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = auth.uid())
         order by created_at limit 1;
    elsif v_role = 'courier' then
        select details_at into v_details
          from public.couriers where profile_id = auth.uid();
    else
        return jsonb_build_object('ok', false, 'reason', 'NOT_APPLICABLE');
    end if;

    v_missing := public.my_missing_documents();

    if v_details is null then
        return jsonb_build_object('ok', false, 'reason', 'DETAILS_MISSING', 'missing', to_jsonb(v_missing));
    end if;
    if array_length(v_missing, 1) is not null then
        return jsonb_build_object('ok', false, 'reason', 'DOCUMENTS_MISSING', 'missing', to_jsonb(v_missing));
    end if;

    if v_role in ('shop', 'cook') then
        update public.shops set submitted_at = now()
         where id in (select shop_id from public.shop_members where profile_id = auth.uid())
           and submitted_at is null;
    else
        update public.couriers set submitted_at = now()
         where profile_id = auth.uid() and submitted_at is null;
    end if;

    return jsonb_build_object('ok', true);
end $$;

grant execute on function public.submit_my_application() to authenticated;

-- ============================================================
-- ٦. حالة المراجعة (نسخة 0031 + 'cook')
-- ============================================================
create or replace function public.my_review_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_profile   public.profiles;
    v_status    text := 'approved';
    v_note      text;
    v_docs      jsonb := '[]'::jsonb;
    v_items     jsonb := '[]'::jsonb;
    v_details   timestamptz;
    v_submitted timestamptz;
begin
    select * into v_profile from public.profiles where id = auth.uid();
    if v_profile.id is null then
        return jsonb_build_object('can_work', false, 'status', 'none');
    end if;

    if v_profile.role in ('shop', 'cook') then
        select coalesce(review_status, 'pending'), review_note, details_at, submitted_at
          into v_status, v_note, v_details, v_submitted
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = v_profile.id)
         order by created_at limit 1;
    elsif v_profile.role = 'courier' then
        select coalesce(review_status, 'pending'), review_note, details_at, submitted_at
          into v_status, v_note, v_details, v_submitted
          from public.couriers where profile_id = v_profile.id;
    end if;

    v_status := coalesce(v_status, 'approved');

    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'status', review_status,
                                                 'path', storage_path, 'note', review_note)), '[]'::jsonb)
      into v_docs
      from public.documents where profile_id = v_profile.id;

    select coalesce(jsonb_agg(jsonb_build_object(
                'kind', k.kind,
                'status', coalesce(d.review_status, 'missing'),
                'note', d.review_note,
                'declined', (d.storage_path = 'declined')) order by k.ord), '[]'::jsonb)
      into v_items
      from unnest(public._required_documents(v_profile.id)) with ordinality as k(kind, ord)
      left join public.documents d
             on d.profile_id = v_profile.id and d.kind = k.kind;

    return jsonb_build_object(
        'role', v_profile.role,
        'status', v_status,
        'note', v_note,
        'number_confirmed', v_profile.number_confirmed,
        'documents', v_docs,
        'items', v_items,
        'needs_documents', v_profile.role in ('shop', 'cook', 'courier'),
        'details_done', v_details is not null,
        'submitted', v_submitted is not null,
        'missing_documents', to_jsonb(public.my_missing_documents()),
        'can_work', (v_profile.role in ('customer', 'ops'))
                    or (v_status = 'approved' and v_profile.number_confirmed)
    );
end $$;

grant execute on function public.my_review_state() to authenticated;

-- ============================================================
-- ٧. سياسة الإدخال (نسخة 0001 + 'cook')
-- ============================================================
drop policy if exists shops_insert on public.shops;
create policy shops_insert on public.shops for insert to authenticated
    with check (public.is_ops() or public.my_role() in ('shop', 'cook'));

-- ============================================================
-- ٨. my_shop_private بترجّع رقم المحفظة كمان (نسخة 0175 + عمود)
-- ============================================================
create or replace function public.my_shop_private()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'shop_id', s.id,
           'address_text', coalesce(p.address_text, s.address_text),
           'lat', coalesce(p.lat, s.lat),
           'lng', coalesce(p.lng, s.lng),
           'phone', coalesce(p.phone, s.phone),
           'wallet_number', s.wallet_number
         ) order by s.created_at), '[]'::jsonb)
  from public.shops s
  left join public.shop_private p on p.shop_id = s.id
  where exists (
    select 1 from public.shop_members m
    where m.shop_id = s.id and m.profile_id = auth.uid()
  );
$function$;

revoke all on function public.my_shop_private() from public, anon;
grant execute on function public.my_shop_private() to authenticated;

notify pgrst, 'reload schema';


-- ============================================================
-- القراءة بعد التطبيق (بحساب حقيقي، مش من نص الميجريشن)
-- ============================================================
--  ١. حساب جديد بيدور 'cook':
--     select public.create_my_profile('cook', 'اسم');
--     المتوقع: صف واحد، role = 'cook'.
--
--  ٢. نفس الحساب بيعمل مطبخه:
--     select public.create_my_shop('مطبخ أم أحمد', '٧ شارع كذا، المرج الجديدة',
--                                  30.0, 31.3, '01000000000', 20, '01000000000');
--     المتوقع: seller_kind = 'home_kitchen'، وaddress_text = اسم المنطقة،
--     وphone = null، والصف في shop_private فيه العنوان الحقيقي.
--
--  ٣. من حساب عميل تاني:
--     select address_text, phone from public.shops where seller_kind = 'home_kitchen';
--     المتوقع: 42501 (صلاحية مسحوبة) — مش عنوان.
--     select id, name, seller_kind, is_open from public.shops where seller_kind = 'home_kitchen';
--     المتوقع: شغال، والصف مقروء، ومفيهوش عنوان.
--
--  ٤. محاولة كتابة شارع في الصف العام:
--     update public.shops set address_text = '٧ شارع كذا' where seller_kind = 'home_kitchen';
--     المتوقع: HOME_KITCHEN_ADDRESS_PRIVATE.
--
--  ٥. البوابة:
--     select public.my_review_state() ->> 'missing_documents';
--     المتوقع للطبّاخة: ["owner_id"] قبل ما ترفع بطاقتها، و[] بعدها.
--
--  ٦. رقم المحفظة لصاحب المطبخ:
--     select public.my_shop_private();
--     المتوقع: wallet_number اللي اتكتب وقت الإنشاء.


-- ============================================================
-- ٩. _recompute_review: الطبّاخة زي المحل (نسخة 0153 + 'cook')
-- ============================================================
-- من غير السطرين دول، دور 'cook' بيعدي من البوابة من غير ما يكتب حالة:
-- الدالة بتحسب الحالة وبعدين مابتلاقيش فرع يكتبها، فالمطبخ يفضل pending
-- للأبد حتى لو كل ورقه اتقبل.
CREATE OR REPLACE FUNCTION public._recompute_review(p_profile_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_role     text;
    v_required text[];
    v_total    integer;
    v_approved integer;
    v_rejected integer;
    v_status   text;
    v_current  text;
begin
    select role into v_role from public.profiles where id = p_profile_id;
    v_required := public._required_documents(p_profile_id);
    v_total := coalesce(array_length(v_required, 1), 0);
    if v_total = 0 then return null; end if;

    select count(*) into v_rejected
      from public.documents
     where profile_id = p_profile_id and kind = any(v_required)
       and review_status = 'rejected';

    select count(distinct kind) into v_approved
      from public.documents
     where profile_id = p_profile_id and kind = any(v_required)
       and review_status = 'approved';

    -- الحساب اللي شغال بالفعل ما بيتقفلش لمجرد إن المراجعة لسه ما خلصتش:
    -- القرار بيرجع لتحت بس لو فيه صنف مرفوض، أو لما كل الأصناف تتقبل.
    if v_role in ('shop', 'cook') then
        select coalesce(review_status, 'pending') into v_current
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = p_profile_id)
         order by created_at limit 1;
    elsif v_role = 'courier' then
        select coalesce(review_status, 'pending') into v_current
          from public.couriers where profile_id = p_profile_id;
    end if;

    if v_rejected > 0 then
        v_status := 'rejected';
    elsif v_approved >= v_total then
        v_status := 'approved';
    elsif v_current = 'approved' then
        v_status := 'approved';
    else
        v_status := 'pending';
    end if;

    if v_role in ('shop', 'cook') then
        update public.shops set review_status = v_status, updated_at = now()
         where id in (select shop_id from public.shop_members where profile_id = p_profile_id);
    elsif v_role = 'courier' then
        update public.couriers set review_status = v_status
         where profile_id = p_profile_id;
    end if;

    return v_status;
end $function$


