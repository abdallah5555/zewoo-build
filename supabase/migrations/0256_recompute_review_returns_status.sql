-- _recompute_review بيرجّع الحالة الحالية بدل null لما الحساب مالوش مستندات مطلوبة.
--
-- ليه: المحل والمطبخ مالهمش مستند إجباري بالتصميم (البطاقة اختيارية وبتدّي شارة
-- «موثّق» بس)، فالدالة كانت بتخرج بـnull. النتيجة إن ops_set_document_review
-- بيرجّع {"account_status": null} للمحل، وشاشة الإدارة مش عارفة تعرض حالة الحساب
-- بعد ما تقبل مستنده — مع إن الحالة نفسها صح ومالمستش.
--
-- التغيير: لما مفيش مستندات مطلوبة، بترجّع حالة الحساب الحالية زي ما هي، من غير
-- أي كتابة. مفيش تغيير في أي مسار بيرجّع مستندات فعلًا.

create or replace function public._recompute_review(p_profile_id uuid)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role     text;
    v_required text[];
    v_total    integer;
    v_rejected integer;
    v_status   text;
    v_current  text;
begin
    perform set_config('delivery.review_write', 'on', true);

    select role into v_role from public.profiles where id = p_profile_id;
    v_required := public._required_documents(p_profile_id);
    v_total := coalesce(array_length(v_required, 1), 0);
    if v_total = 0 then
        -- مفيش مستندات مطلوبة: الحالة الحالية هي الجواب، ومفيش حاجة تتكتب.
        if v_role in ('shop', 'cook') then
            select coalesce(review_status, 'pending') into v_current
              from public.shops
             where id in (select shop_id from public.shop_members where profile_id = p_profile_id)
             order by created_at limit 1;
        elsif v_role = 'courier' then
            select coalesce(review_status, 'pending') into v_current
              from public.couriers where profile_id = p_profile_id;
        end if;
        perform set_config('delivery.review_write', 'off', true);
        return coalesce(v_current, 'pending');
    end if;

    select count(*) into v_rejected
      from public.documents
     where profile_id = p_profile_id and kind = any(v_required)
       and review_status = 'rejected';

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
    elsif v_current = 'approved' then
        v_status := 'approved';
    else
        v_status := 'pending';
    end if;

    if v_role in ('shop', 'cook') then
        update public.shops set review_status = v_status, updated_at = now()
         where id in (select shop_id from shop_members where profile_id = p_profile_id);
    elsif v_role = 'courier' then
        update public.couriers set review_status = v_status
         where profile_id = p_profile_id;
    end if;

    perform set_config('delivery.review_write', 'off', true);
    return v_status;
end
$function$;
