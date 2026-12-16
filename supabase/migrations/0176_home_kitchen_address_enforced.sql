-- 0176: عنوان مطبخ البيت ما ينفعش يتخزن في الصف العام، والداتابيز هي اللي بتمنعه.
--
-- 0175 نقل العنوان لمكان خاص ومسح الصف العام، بس ده كان update مرة واحدة. أي
-- مطبخ جديد بعد كده كان هيرجع يحط شارعه في الصف اللي أي عميل مسجل بيقراه.
-- الإصلاح هنا مش تنظيف بعدين، هو رفض: لو الصف العام لمطبخ بيتي فيه عنوان شارع،
-- الكتابة بترمي HOME_KITCHEN_ADDRESS_PRIVATE، واللي بيحاول يعرف يعمل إيه.
--
-- والمسار الصح بقى دالتين:
--   shop_save_my_address  — صاحب المحل (أو الأوبس) بيحفظ عنوانه ونقطته وتليفونه،
--                            فيروحوا للجدول الخاص، والصف العام ياخد اسم المنطقة.
--   ops_make_home_kitchen — تحويل محل لمطبخ بيتي: بينقل عنوانه الحالي للجدول
--                            الخاص وبعدين يقلب النوع، عشان التحويل نفسه ما يترفضش.

-- اسم المنطقة اللي بيتكتب في الصف العام، من الزون نفسها.
create or replace function public._shop_area_label(p_zone_id uuid)
returns text
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce((select z.display_name from public.zones z where z.id = p_zone_id), 'منطقة التوصيل')
$function$;

revoke all on function public._shop_area_label(uuid) from public, anon;

create or replace function public._shops_home_kitchen_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.seller_kind = 'home_kitchen'
       and new.address_text is not null
       and new.address_text is distinct from public._shop_area_label(new.zone_id) then
        raise exception using
            message = 'HOME_KITCHEN_ADDRESS_PRIVATE',
            detail  = 'الصف العام لمطبخ البيت ما ينفعش يشيل عنوان شارع. العنوان بيتحفظ بـshop_save_my_address، والصف العام بياخد اسم المنطقة.';
    end if;
    return new;
end $function$;

revoke all on function public._shops_home_kitchen_guard() from public, anon;

drop trigger if exists shops_home_kitchen_address_guard on public.shops;
create trigger shops_home_kitchen_address_guard
    before insert or update on public.shops
    for each row
    execute function public._shops_home_kitchen_guard();

-- حفظ العنوان: للخاص دايمًا، وللعام حسب نوع البائع.
create or replace function public.shop_save_my_address(
    p_shop_id      uuid,
    p_address_text text,
    p_lat          double precision,
    p_lng          double precision,
    p_phone        text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop public.shops;
    v_area text;
begin
    if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into v_shop from public.shops where id = p_shop_id for update;
    if not found then raise exception 'SHOP_NOT_FOUND'; end if;
    if not (public.is_ops() or public.shop_has_perm(p_shop_id, 'shop_details')) then
        raise exception 'NOT_ALLOWED';
    end if;

    if p_address_text is null or length(btrim(p_address_text)) < 5 then
        raise exception 'ADDRESS_REQUIRED';
    end if;
    if p_lat is null or p_lng is null then raise exception 'LOCATION_REQUIRED'; end if;

    insert into public.shop_private (shop_id, address_text, lat, lng, phone)
    values (p_shop_id, btrim(p_address_text), p_lat, p_lng, nullif(btrim(coalesce(p_phone, '')), ''))
    on conflict (shop_id) do update
       set address_text = excluded.address_text,
           lat          = excluded.lat,
           lng          = excluded.lng,
           phone        = excluded.phone,
           updated_at   = now();

    v_area := public._shop_area_label(v_shop.zone_id);

    update public.shops
       set address_text = case when v_shop.seller_kind = 'home_kitchen' then v_area
                               else btrim(p_address_text) end,
           phone        = case when v_shop.seller_kind = 'home_kitchen' then null
                               else nullif(btrim(coalesce(p_phone, '')), '') end,
           lat          = p_lat,
           lng          = p_lng,
           updated_at   = now()
     where id = p_shop_id;

    return jsonb_build_object(
        'ok', true,
        'shop_id', p_shop_id,
        'seller_kind', v_shop.seller_kind,
        'public_address', case when v_shop.seller_kind = 'home_kitchen' then v_area else btrim(p_address_text) end);
end $function$;

revoke all on function public.shop_save_my_address(uuid, text, double precision, double precision, text) from public, anon;
grant execute on function public.shop_save_my_address(uuid, text, double precision, double precision, text) to authenticated;

-- تحويل محل لمطبخ بيتي: العنوان بينتقل للخاص في نفس الحركة، وبعدها النوع بيقلب.
create or replace function public.ops_make_home_kitchen(p_shop_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop public.shops;
    v_area text;
begin
    perform public._ops_guard();

    select * into v_shop from public.shops where id = p_shop_id for update;
    if not found then raise exception 'SHOP_NOT_FOUND'; end if;

    insert into public.shop_private (shop_id, address_text, lat, lng, phone)
    values (p_shop_id, v_shop.address_text, v_shop.lat, v_shop.lng, v_shop.phone)
    on conflict (shop_id) do update
       set address_text = coalesce(public.shop_private.address_text, excluded.address_text),
           lat          = coalesce(public.shop_private.lat, excluded.lat),
           lng          = coalesce(public.shop_private.lng, excluded.lng),
           phone        = coalesce(public.shop_private.phone, excluded.phone),
           updated_at   = now();

    v_area := public._shop_area_label(v_shop.zone_id);

    update public.shops
       set seller_kind  = 'home_kitchen',
           address_text = v_area,
           phone        = null,
           updated_at   = now()
     where id = p_shop_id;

    return jsonb_build_object('ok', true, 'shop_id', p_shop_id, 'public_address', v_area);
end $function$;

revoke all on function public.ops_make_home_kitchen(uuid) from public, anon;
grant execute on function public.ops_make_home_kitchen(uuid) to authenticated;

-- القراءة بعد التطبيق:
--   1. select name, seller_kind, address_text, phone from public.shops where seller_kind='home_kitchen';
--      المتوقع: الاسم المنطقة، والتليفون null.
--   2. محاولة كتابة شارع في الصف العام لمطبخ بيتي (update أو insert) بترمي
--      HOME_KITCHEN_ADDRESS_PRIVATE.
--   3. المطاعم زي ما هي: update على عنوانها العام بينجح.
