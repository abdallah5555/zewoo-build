-- 0183 — the kitchen's public address rule has to survive an edit, not only a creation.
--
-- 0176 put a BEFORE INSERT OR UPDATE trigger on public.shops that refuses a
-- street address in a home kitchen's public row. That trigger already fires on
-- plain UPDATEs, so updateShop was covered from the start: proven below.
--
-- What was open was the other door. `authenticated` holds UPDATE on
-- shops.seller_kind, so a home kitchen owner could set seller_kind='restaurant'
-- in one statement and then write her street into address_text in the next,
-- because the guard only looked at NEW.seller_kind. The same gap existed on
-- INSERT: a cook could insert a shop row directly with seller_kind='restaurant'
-- and a street address, and any signed-in account could read it.
--
-- So this migration moves the rule to where the client cannot move it: the kind
-- of shop comes from the account's role, and once a row is a home kitchen it
-- stays one until ops says otherwise.
--
-- Not touched here, and reported separately: review_status is still writable by
-- the client, so a shop row can be inserted or updated as 'approved' directly.
-- That is a visibility hole, not an address hole, and _recompute_review sets
-- review_status itself from a client session, so it needs its own decision.

create or replace function public._shops_home_kitchen_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_caller uuid := auth.uid();
    v_ops    boolean := public.is_ops();
    v_role   text;
    v_was    boolean := false;
    v_is     boolean;
    v_area   text;
begin
    -- ١) النوع من الدور، مش من الكلاينت.
    --    اللي جاي من غير مستخدم (service_role، هجرات، كرون) بيعدّي زي ما هو.
    if v_caller is not null and not v_ops then
        if tg_op = 'INSERT' then
            --    الإدخال المباشر مش بنرفضه، بنصلّح نوعه: حساب الطبّاخ بيفتح مطبخ بيتي
            --    حتى لو الكلاينت ما بعتش seller_kind أو بعت restaurant.
            v_role := public.my_role();
            new.seller_kind := case when v_role = 'cook' then 'home_kitchen' else 'restaurant' end;
        elsif new.seller_kind is distinct from old.seller_kind then
            raise exception using
                message = 'SELLER_KIND_LOCKED',
                detail  = 'نوع المحل مش بيتغيّر من صاحب المحل. لو محتاج يتغيّر، الإدارة هي اللي بتغيّره.';
        end if;
    end if;

    -- ٢) العنوان العلني لمطبخ البيت: اسم المنطقة وبس.
    --    الفحص على الصف اللي كان مطبخ واللي بقى مطبخ، عشان تحويل مطبخ لمطعم
    --    ما يبقاش باب خلفي. الاستثناء الوحيد: الأوبس بتحوّل مطبخ لمطعم.
    if tg_op = 'UPDATE' then
        v_was := old.seller_kind = 'home_kitchen';
    end if;
    v_is := new.seller_kind = 'home_kitchen';

    if (v_is or v_was) and new.address_text is not null then
        v_area := public._shop_area_label(new.zone_id);
        if btrim(new.address_text) is distinct from btrim(v_area)
           and not (v_was and not v_is and v_ops) then
            raise exception using
                message = 'HOME_KITCHEN_ADDRESS_PRIVATE',
                detail  = 'الصف العام لمطبخ البيت ما ينفعش يشيل عنوان شارع. العنوان بيتحفظ بـshop_save_my_address، والصف العام بياخد اسم المنطقة.',
                hint    = 'KITCHEN_PUBLIC_ADDRESS_MUST_BE_AREA';
        end if;
    end if;

    return new;
end $function$;

-- التريجر من 0176 موجود بنفس الاسم ونفس التوقيت (before insert or update, لكل صف)،
-- فمش بنعمله من تاني. السطر ده بيوقف لو اتشال في يوم.
do $$
begin
    if not exists (
        select 1 from pg_trigger
         where tgrelid = 'public.shops'::regclass
           and tgname = 'shops_home_kitchen_address_guard'
           and not tgisinternal
    ) then
        raise exception '0183: التريجر shops_home_kitchen_address_guard مش موجود على public.shops';
    end if;
end $$;

-- الدالة بتتنفذ بالتريجر، فمش محتاجة grant تنفيذ للكلاينت.
revoke all on function public._shops_home_kitchen_guard() from public;
