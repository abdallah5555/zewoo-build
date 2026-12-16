-- 0126: إنشاء المحل كان بيفشل على shop_members_role_check.
--
-- السبب مش القيد ومش التطبيق: العمود نفسه. 0111 ظبطت الـ default على 'owner'
-- ووصل التريجر، وبعدها 0112 رجّعت الـ default لـ 'custom' (بقايا الجدول
-- الأصلي). create_my_shop بتكتب (shop_id, profile_id, is_owner) بس، فالدور
-- بياخد الـ default 'custom'، والتريجر بيسيبه لأنه مش null، والقيد بيرفضه
-- لأن المسموح owner/manager/cashier.
--
-- الإصلاح: الـ default يبقى 'cashier' (أقل صلاحية، ومحدش يبقى صاحب محل
-- بالغلط)، وcreate_my_shop تكتب 'owner' صريح، والتريجر يصلّح أي دور مش معروف
-- بدل ما يعدّي قيمة تكسر القيد. القيد زي ما هو، وكل الصفوف الموجودة owner.

begin;

alter table public.shop_members alter column role set default 'cashier';

create or replace function public._tg_shop_member_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    -- الدور: اللي جاي لو معروف، وإلا يتحدد من is_owner. كده أي مسار قديم
    -- بيبعت قيمة غريبة ما يكسرش القيد، وبيقع على أقل صلاحية.
    if new.role is null or new.role not in ('owner', 'manager', 'cashier') then
        new.role := case when new.is_owner then 'owner' else 'cashier' end;
    end if;
    new.is_owner := (new.role = 'owner');
    return new;
end $$;

-- نسخة غلط اتكتبت في نفس الميجريشن بترتيب باراميترز تاني، وبتعمل overload
-- فـ PostgREST ما بيعرفش يختار. بتتشال.
drop function if exists public.create_my_shop(text, text, double precision, double precision, text, text, integer, text, text);

create or replace function public.create_my_shop(p_name text, p_address_text text, p_lat double precision, p_lng double precision, p_phone text DEFAULT NULL::text, p_prep_minutes integer DEFAULT 15, p_wallet_number text DEFAULT NULL::text, p_external_url text DEFAULT NULL::text, p_logo_url text DEFAULT NULL::text)
returns public.shops
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_me    uuid := auth.uid();
    v_zone  public.zones;
    v_shop  public.shops;
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if public.my_role() not in ('shop', 'ops') then raise exception 'ONLY_SHOPS_CAN_OPEN'; end if;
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

    insert into public.shops (zone_id, name, logo_url, phone, address_text, lat, lng,
                              prep_minutes, wallet_number, external_url)
    values (v_zone.id,
            btrim(p_name),
            nullif(btrim(coalesce(p_logo_url, '')), ''),
            nullif(btrim(coalesce(p_phone, '')), ''),
            btrim(p_address_text),
            p_lat, p_lng,
            least(greatest(coalesce(p_prep_minutes, 15), 0), 240),
            nullif(btrim(coalesce(p_wallet_number, '')), ''),
            nullif(btrim(coalesce(p_external_url, '')), ''))
    returning * into v_shop;

    -- الدور لازم يتكتب صريح: العمود ليه default دلوقتي 'cashier'، والتريجر
    -- بيسيب القيمة اللي بتوصل زي ما هي، فلو سيبناها فاضية صاحب المحل هيبقى
    -- كاشير ومحله من غير صاحب.
    insert into public.shop_members (shop_id, profile_id, is_owner, role)
    values (v_shop.id, v_me, true, 'owner');

    return v_shop;
end $function$;

notify pgrst, 'reload schema';
commit;
