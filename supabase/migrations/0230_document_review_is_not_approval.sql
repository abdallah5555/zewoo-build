-- 0230: قبول آخر مستند مبقاش موافقة على الحساب.
--
-- اللي كان بيحصل: مستند المحل المطلوب واحد (بطاقة صاحب المحل). الأوبس تدوس
-- «اقبل المستند ده» على صورة بطاقة، و_recompute_review تلاقي كل الأصناف
-- المطلوبة مقبولة فتحوّل المحل نفسه لـapproved في نفس اللحظة. يعني محل بيتفتح
-- للعملاء من غير ما حد قرر يفتحه، والقرار اتاخد في زرار اسمه «اقبل المستند».
-- ده حصل فعلاً على حساب تجربة الساعة ١٨:٥٦ وعدّاد المستني نقص واحد.
--
-- الموافقة على محل هي اللي بتخلي مطبخ يبيع أكل لناس، ومينفعش تكون أثر جانبي
-- لصورة. اللي بيفضل تلقائي هو الرفض بس: مستند مرفوض بيوقف الحساب، لأن ده
-- تحذير مش قرار.
--
-- اللي بيتغيّر هنا سطر واحد: شرط «كل المستندات مقبولة = approved» بيتشال.
-- حساب معتمد بالفعل بيفضل معتمد لما حد يرفع مستند جديد (مش بينزل لمجرد الرفع)،
-- والحساب اللي لسه مش معتمد بيفضل pending لحد ما الأوبس تدوس «وافق».

create or replace function public._recompute_review(p_profile_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_role     text;
    v_required text[];
    v_total    integer;
    v_rejected integer;
    v_status   text;
    v_current  text;
begin
    -- الكتابة الجاية من هنا داخلية: بتغيّر review_status بعد ما تقرا المستندات.
    perform set_config('delivery.review_write', 'on', true);

    select role into v_role from public.profiles where id = p_profile_id;
    v_required := public._required_documents(p_profile_id);
    v_total := coalesce(array_length(v_required, 1), 0);
    if v_total = 0 then
        perform set_config('delivery.review_write', 'off', true);
        return null;
    end if;

    select count(*) into v_rejected
      from public.documents
     where profile_id = p_profile_id and kind = any(v_required)
       and review_status = 'rejected';

    -- الحساب اللي شغال بالفعل ما بيتقفلش لمجرد إن المراجعة لسه ما خلصتش.
    if v_role in ('shop', 'cook') then
        select coalesce(review_status, 'pending') into v_current
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = p_profile_id)
         order by created_at limit 1;
    elsif v_role = 'courier' then
        select coalesce(review_status, 'pending') into v_current
          from public.couriers where profile_id = p_profile_id;
    end if;

    -- مستند مرفوض بيوقف الحساب. الموافقة لأ: قرار مقصود من كارت المراجعة.
    if v_rejected > 0 then
        v_status := 'rejected';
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

    perform set_config('delivery.review_write', 'off', true);
    return v_status;
end
$function$;

comment on function public._recompute_review(uuid) is
    'حالة الحساب من المستندات: مرفوض = موقوف، غير كده = pending لحد ما الأوبس توافق. قبول آخر مستند مش موافقة.';
