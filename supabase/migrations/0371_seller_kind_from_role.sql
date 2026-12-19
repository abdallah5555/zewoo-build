-- 0371: نوع البائع بيتحدد من الدور لكل الأنواع التلاتة.
--
-- اللي اتلقط بالاختبار: التريجر `_shops_home_kitchen_guard` (من 0183) كان
-- بيفرض على أي إدخال من مستخدم عادي `case when v_role='cook' then 'home_kitchen'
-- else 'restaurant' end` — فبائع «حاجات من البيت» كان صفه بيتكتب `restaurant`
-- مهما بعت. المطبخ البيتي كان شغال لأنه كان الحالة الوحيدة المذكورة.
-- الهجرة دي بتخلي النوع يطلع من الدور للأنواع التلاتة، وبتخفي عنوان وتليفون
-- بائع الحاجات زي المطبخ البيتي (بيت شخص برضه).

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
    v_private boolean;
begin
    -- ١) النوع من الدور، مش من الكلاينت.
    --    اللي جاي من غير مستخدم (service_role، هجرات، كرون) بيعدّي زي ما هو.
    if v_caller is not null and not v_ops then
        if tg_op = 'INSERT' then
            --    الإدخال المباشر مش بنرفضه، بنصلّح نوعه من دور صاحبه:
            --    الطبّاخ بيفتح مطبخ بيتي، وبائع الحاجات بيفتح «حاجات من البيت»،
            --    وأي حد تاني محل عادي.
            v_role := public.my_role();
            new.seller_kind := case
                when v_role = 'cook' then 'home_kitchen'
                when v_role = 'home_goods' then 'home_goods'
                else 'restaurant'
            end;
        elsif new.seller_kind is distinct from old.seller_kind then
            raise exception using
                message = 'SELLER_KIND_LOCKED',
                detail  = 'نوع المحل مش بيتغيّر من صاحب المحل. لو محتاج يتغيّر، الإدارة هي اللي بتغيّره.';
        end if;
    end if;

    -- ٢) العنوان العلني للمطبخ البيتي وبائع الحاجات: اسم المنطقة وبس.
    if tg_op = 'UPDATE' then
        v_was := old.seller_kind in ('home_kitchen', 'home_goods');
    end if;
    v_is := new.seller_kind in ('home_kitchen', 'home_goods');
    v_private := v_is or v_was;

    if v_private and new.address_text is not null then
        v_area := public._shop_area_label(new.zone_id);
        if btrim(new.address_text) is distinct from btrim(v_area)
           and not (v_was and not v_is and v_ops) then
            raise exception using
                message = 'HOME_KITCHEN_ADDRESS_PRIVATE',
                detail  = 'الصف العام للبيت ما ينفعش يشيل عنوان شارع. العنوان بيتحفظ بـshop_save_my_address، والصف العام بياخد اسم المنطقة.',
                hint    = 'KITCHEN_PUBLIC_ADDRESS_MUST_BE_AREA';
        end if;
    end if;

    -- ٣) تليفون بائع الحاجات من بيته ما بيظهرش في الصف العام، زي المطبخ البيتي.
    if v_is and new.phone is not null then
        new.phone := null;
    end if;

    return new;
end $function$;

revoke all on function public._shops_home_kitchen_guard() from public;
