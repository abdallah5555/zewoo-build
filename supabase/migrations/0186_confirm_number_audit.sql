-- 0186: زرار تأكيد الرقم بيسجّل مين ضغطه وامتى.
--
-- 0185 خلّى الرقم المتأكد هو اللي بيفتح أول أوردر. يعني ops_confirm_number بقت
-- البوابة اللي بتسمح لشخص يطلب، وهي كانت بتكتب number_confirmed وupdated_at
-- وبس: من 21 بروفايل متأكد، 3 عندهم number_confirmed_by و12 عندهم الوقت.
-- العمودين اتحطوا بعد كده ومحدش وصّلهم.
--
-- نفس قاعدة الفلوس: الصف اللي بيقفل حاجة بيسجّل مين قفلها. تأكيد ← اسم الأوبس
-- والوقت. إلغاء تأكيد ← الاتنين بيتشالوا، عشان الصف ما يفضلش بيقول إن حد أكد
-- رقم مش متأكد.

create or replace function public.ops_confirm_number(p_profile_id uuid, p_confirmed boolean)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if not public.is_ops() then
        raise exception 'OPS_ONLY';
    end if;
    if p_confirmed is null then
        raise exception 'BAD_STATUS';
    end if;

    update public.profiles
       set number_confirmed    = p_confirmed,
           number_confirmed_by = case when p_confirmed then auth.uid() else null end,
           number_confirmed_at = case when p_confirmed then now() else null end,
           updated_at          = now()
     where id = p_profile_id;

    if not found then
        raise exception 'PROFILE_NOT_FOUND';
    end if;
end $function$;
