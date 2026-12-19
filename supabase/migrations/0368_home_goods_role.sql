-- 0368: نوع البائع التالت «حاجات من البيت» في الداتابيز.
-- القرار (main، ١٩ ديسمبر): نوع تالت في التسجيل، والأوبس بتوافق عليه زي أي محل.
-- نفس حماية المطبخ البيتي: العنوان الحقيقي في shop_private، والصف العام بياخد
-- اسم المنطقة والتليفون مخفي — لأنه بيت شخص برضه.
-- مفيش أي صف بيتغير ومفيش فلوس بتتلمس.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
    add constraint profiles_role_check
    check (role = any (array['customer','shop','cook','courier','ops','captain','home_goods'])) not valid;
alter table public.profiles validate constraint profiles_role_check;

CREATE OR REPLACE FUNCTION public.create_my_profile(p_role text, p_full_name text DEFAULT NULL::text)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_id      uuid := auth.uid();
    v_email   text;
    v_phone   text;
    v_profile public.profiles;
begin
    if v_id is null then
        raise exception 'NOT_AUTHENTICATED';
    end if;
    if p_role is null or p_role not in ('customer', 'shop', 'cook', 'courier', 'home_goods') then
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
end $function$;

CREATE OR REPLACE FUNCTION public.create_my_shop(p_name text, p_address_text text, p_lat double precision, p_lng double precision, p_phone text DEFAULT NULL::text, p_prep_minutes integer DEFAULT 15, p_wallet_number text DEFAULT NULL::text, p_external_url text DEFAULT NULL::text, p_logo_url text DEFAULT NULL::text)
 RETURNS shops
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_me      uuid := auth.uid();
    v_role    text;
    v_zone    public.zones;
    v_shop    public.shops;
    v_kitchen boolean;
    v_goods   boolean;
    v_area    text;
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;

    v_role := public.my_role();
    if v_role not in ('shop', 'cook', 'home_goods', 'ops') then raise exception 'ONLY_SHOPS_CAN_OPEN'; end if;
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
    v_goods   := (v_role = 'home_goods');
    v_area    := public._shop_area_label(v_zone.id);

    insert into public.shops (zone_id, name, logo_url, phone, address_text, lat, lng,
                              prep_minutes, wallet_number, external_url, seller_kind)
    values (v_zone.id,
            btrim(p_name),
            nullif(btrim(coalesce(p_logo_url, '')), ''),
            -- مطبخ بيتي: تليفونه ما بيظهرش في الصف العام.
            case when v_kitchen then null else public._local_mobile(p_phone) end,
            -- مطبخ بيتي: الصف العام بياخد اسم المنطقة. العنوان الحقيقي تحت،
            -- في shop_private. التريجر من 0176 بيرفض غير كده.
            case when v_kitchen or v_goods then v_area else btrim(p_address_text) end,
            p_lat, p_lng,
            least(greatest(coalesce(p_prep_minutes, 15), 0), 240),
            nullif(btrim(coalesce(p_wallet_number, '')), ''),
            nullif(btrim(coalesce(p_external_url, '')), ''),
            case when v_kitchen then 'home_kitchen' when v_goods then 'home_goods' else 'restaurant' end)
    returning * into v_shop;

    if v_kitchen or v_goods then
        insert into public.shop_private (shop_id, address_text, lat, lng, phone)
        values (v_shop.id, btrim(p_address_text), p_lat, p_lng,
                public._local_mobile(p_phone))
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
