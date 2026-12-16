-- محل ما ينفعش يتوافق عليه وهو مالوش ولا منتج متاح.
--
-- ليه: الموافقة معناها «المحل ده جاهز يستقبل أوردرات». محل صفر منتجات بيظهر
-- للعميل ومفيش حاجة يتطلبها، والعميل بيقفل التطبيق. الفحص كان في الشاشة بس،
-- فأي نداء مباشر (أو شاشة قديمة) بيعدّي محل فاضي.
--
-- الحارس على **الانتقال لـapproved** بس، مش على الحالة الحالية: محل متوافق عليه
-- بمنتجات وبعدين صاحب المحل شالهم أو قفلهم — ده مش شغل الحارس ده، وما بيتلمسش.
-- الشرط قبل استثناء الأوبس، عشان الحاجز ما يتخطاش من أي مسار.

create or replace function public._shops_review_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_caller uuid := auth.uid();
    v_flag   text := current_setting('delivery.review_write', true);
begin
    -- الموافقة على محل: لازم منتج واحد متاح على الأقل.
    if tg_op = 'UPDATE'
       and new.review_status = 'approved'
       and old.review_status is distinct from 'approved' then
        if not exists (
            select 1 from public.products pr
             where pr.shop_id = new.id
               and coalesce(pr.is_available, true)
        ) then
            raise exception using
                message = 'المحل ده مالوش منتجات، ضيف منتج واحد على الأقل قبل الموافقة',
                detail  = 'SHOP_HAS_NO_PRODUCTS';
        end if;
    end if;

    -- الخدمة والهجرات والكرون (مفيش مستخدم) والأوبس والمسار الداخلي: بيعدّوا.
    if v_caller is null or public.is_ops() or coalesce(v_flag, '') = 'on' then
        return new;
    end if;

    if tg_op = 'INSERT' then
        -- أي محل جديد من مستخدم عادي بيبدأ pending، حتى لو الكلاينت بعت approved.
        new.review_status := 'pending';
        return new;
    end if;

    if new.review_status is distinct from old.review_status then
        raise exception using
            message = 'REVIEW_STATUS_OPS_ONLY',
            detail  = 'حالة المراجعة بتتغيّر من الإدارة أو من فحص المستندات، مش من صاحب المحل.';
    end if;

    return new;
end $function$;
