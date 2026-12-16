-- 0177: تأكيد الرقم من إن صاحبه بعت لنا رسالة، مش بكود.
--
-- الرقم اللي صاحبه بيكلمنا منه إثبات أقوى من كود بيتكتب، وأسهل عليه: الزرار
-- بيبقى لينك واتساب عادي من غير كود ينقله. مسار الكود بيفضل شغال كبديل.
--
-- proven_by جديد: whatsapp_sender، عشان الأوبس تفرّق بين إثبات المرسل والكود
-- والمكالمة في التقارير.

create or replace function public.confirm_number_by_sender(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_row   public.number_verifications;
begin
    if v_phone is null then
        return jsonb_build_object('ok', false, 'reason', 'BAD_PHONE');
    end if;

    -- نفس الرقم لازم يكون على الحساب وعلى صف التحقق، والصف لسه pending.
    select nv.* into v_row
      from public.number_verifications nv
      join public.profiles p on p.id = nv.profile_id
     where nv.status = 'pending'
       and public.normalize_phone(nv.phone) = v_phone
       and public.normalize_phone(p.phone) = v_phone
     order by nv.created_at desc
     limit 1;

    if v_row.id is null then
        return jsonb_build_object('ok', false, 'reason', 'NO_PROFILE');
    end if;

    update public.number_verifications
       set status = 'confirmed',
           proven_by = 'whatsapp_sender',
           confirmed_at = now()
     where id = v_row.id;

    update public.profiles
       set number_confirmed = true,
           number_proven_by = 'whatsapp_sender',
           number_confirmed_at = now()
     where id = v_row.profile_id;

    return jsonb_build_object('ok', true, 'profile_id', v_row.profile_id);
end $function$;

-- مش زي مسار الكود: ده بيتأكد من غير كود، فاللي بينده لازم يكون السيرفر بتاعنا
-- (service_role) مش أي حد معاه الـanon key. لو النداء جاي من الكلاينت، اللي
-- بيعرف رقم تليفون يقدر يأكده لغيره. الرفض هنا بصوت عالي عن قصد.
revoke all on function public.confirm_number_by_sender(text) from public, anon, authenticated;
grant execute on function public.confirm_number_by_sender(text) to service_role;

-- القراءة بعد التطبيق:
--   1. نداء بحساب السيرفر على رقم عنده صف pending → ok:true، والصفين اتكتبوا
--      proven_by = whatsapp_sender.
--   2. رقم مش موجود → {ok:false, reason:'NO_PROFILE'} ومن غير أي كتابة.
--   3. نداء بالـanon key → 42501.
