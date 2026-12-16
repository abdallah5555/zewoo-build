-- 0189: رقم المحل — الصيغة، وإصلاح الستة صفوف، واللي بيكتب الرقم، وقيد على العمود.
--
-- خمس محلات من البذرة الليلة كان رقمها مكرر مرتين (201000009995201000009995)،
-- ومطعم الهدى كان رقمه العام شايل صفر زيادة (010000000015). الرقم ده هو اللي
-- الأوبس بتشوفه في طابور المراجعة، فمحدش كان يقدر يتصل بالمحل.
--
-- الكلاينت اتصلح (createShop وsaveShopAddress بيبعتوا normalizePhone أو null)،
-- والبذرة هي اللي كانت بتكتب الرقم مرتين. بس العمود نفسه كان بلا أي فحص، فأي
-- مسار تاني (سكربت، بذرة تانية، إدخال مباشر) كان يقدر يكتب أي حاجة. الهجرة دي
-- بتقفل التلاتة مع بعض: دالة واحدة بتفهم الصيغ المعروفة، الاتنين بيستخدموها،
-- وقيد بيمنع الباقي.
--
-- القيد هنا valid مش NOT VALID: كل الصفوف اتصلحت، مفيش صف استثناء زي الكابتن في 0188.

-- ١) الصيغة المحلية: 11 رقم بتبدأ 01، وبعدها 0 أو 1 أو 2 أو 5.
create or replace function public._local_mobile(p_text text)
returns text
language plpgsql
immutable
set search_path to 'public', 'pg_temp'
as $function$
declare
    d text := regexp_replace(coalesce(p_text, ''), '[^0-9]', '', 'g');
begin
    if d = '' then return null; end if;

    -- الرقم المتكرر مرتين (201000009995201000009995): نص واحد مرتين.
    if length(d) % 2 = 0 and left(d, length(d) / 2) = right(d, length(d) / 2) then
        d := left(d, length(d) / 2);
    end if;

    -- كود البلد
    if left(d, 4) = '0020' then
        d := substr(d, 3);
    elsif left(d, 2) = '20' then
        d := substr(d, 3);
    end if;

    -- الصفر اللي في الأول
    if left(d, 1) <> '0' then
        d := '0' || d;
    end if;

    if d ~ '^01(0|1|2|5)[0-9]{8}$' then
        return d;
    end if;

    -- صفر زيادة في النص (010000000015): لو شيل صفر واحد بالظبط بيرجّع رقم صحيح،
    -- يبقى هو ده. لو فيه أكتر من احتمال واحد، مش بنخمّن وبنرجّع null.
    if length(d) = 12 then
        declare
            v_fix  text;
            v_hits integer := 0;
            v_out  text;
            i integer;
        begin
            for i in 1..length(d) loop
                if substr(d, i, 1) = '0' then
                    v_fix := substr(d, 1, i - 1) || substr(d, i + 1);
                    if v_fix ~ '^01(0|1|2|5)[0-9]{8}$' then
                        v_hits := v_hits + 1;
                        v_out := v_fix;
                    end if;
                end if;
            end loop;
            if v_hits = 1 then return v_out; end if;
            return null;
        end;
    end if;

    return null;
end $function$;

-- ٢) إصلاح الصفوف. أي صف مش قابل للإصلاح بيسيب القيد تحت يفشل بصوت عالي.
update public.shops
   set phone = public._local_mobile(phone)
 where phone is not null
   and phone !~ '^01(0|1|2|5)[0-9]{8}$';

-- الصف ده اتشال رقمه في أول تشغيل للهجرة دي نفسها قبل ما القاعدة تعرف تشيل
-- الصفر الزيادة، فبنرجّعه. على قاعدة نضيفة السطر ده مالوش لازمة (الرقم موجود
-- وهيتصلح فوق) ومالوش ضرر.
update public.shops
   set phone = '01000000015'
 where id = '8c42f95f-d19e-440e-9a31-5edec304e430'
   and phone is null;

-- ٣) اللي بيكتب الرقم: create_my_shop (التسجيل) وshop_save_my_address (تعديل البيانات).
--    create_my_shop بيحوّل أي إدخال غلط لـnull بدل ما يفشّل التسجيل: التليفون
--    اختياري وقت التسجيل، والأوبس بتحطه بعدين.
--    shop_save_my_address بيرفض الغلط بـPHONE_INVALID: صاحب المحل بيكتب الرقم
--    بقصد، فالأصح يقولّه إنه مش رقم بدل ما يمسحه في السكوت.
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
            case when v_kitchen then null else public._local_mobile(p_phone) end,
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

CREATE OR REPLACE FUNCTION public.shop_save_my_address(p_shop_id uuid, p_address_text text, p_lat double precision, p_lng double precision, p_phone text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

    -- رقم التليفون هنا بيتكتب بقصد من صاحب المحل، فلو مش رقم مصري مفهوم
    -- بنرفضه بخطأ مفهوم بدل ما نخزّن نص محدش يقدر يتصل بيه.
    if nullif(btrim(coalesce(p_phone, '')), '') is not null
       and public._local_mobile(p_phone) is null then
        raise exception 'PHONE_INVALID';
    end if;
    if p_lat is null or p_lng is null then raise exception 'LOCATION_REQUIRED'; end if;

    insert into public.shop_private (shop_id, address_text, lat, lng, phone)
    values (p_shop_id, btrim(p_address_text), p_lat, p_lng, public._local_mobile(p_phone))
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
                               else public._local_mobile(p_phone) end,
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


-- ٤) القيد، وكل الصفوف الحالية بتطابقه.
alter table public.shops
    drop constraint if exists shops_phone_shape;

alter table public.shops
    add constraint shops_phone_shape
    check (phone is null or phone ~ '^01(0|1|2|5)[0-9]{8}$');

do $$
declare
    v_bad integer;
begin
    select count(*) into v_bad
      from public.shops
     where phone is not null and phone !~ '^01(0|1|2|5)[0-9]{8}$';
    if v_bad > 0 then
        raise exception '0189: % صف لسه برقم مش مطابق', v_bad;
    end if;

    if not exists (select 1 from pg_constraint
                    where conrelid = 'public.shops'::regclass
                      and conname = 'shops_phone_shape'
                      and convalidated) then
        raise exception '0189: القيد مش مفعّل بالكامل';
    end if;
end $$;
