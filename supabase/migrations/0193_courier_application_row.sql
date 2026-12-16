-- 0193: المندوب اللي بيقدّم من المعالج لازم يبقى له صف في courier_applications.
--
-- submit_my_application كانت بتعمل حاجة واحدة للمندوب: بتكتب couriers.submitted_at.
-- ومش بتكتب أي صف في courier_applications. وشاشة «طلبات مناديب» في لوحة الإدارة
-- بتقرا من courier_applications بس — يعني المندوب اللي قدّم من المعالج مش بيظهر
-- في الطابور خالص، ومفيش زرار «وافق» يقدر يوافق عليه، فميقدرش يشتغل أبدًا.
-- (الصفوف اللي في الجدول جاية من شاشة «اشتغل معانا مندوب» القديمة، مش من المعالج.)
--
-- الإصلاح: بعد ما الطلب يكتمل، الصف يتعمل أو الدرفت يتحوّل pending. وبنعمل
-- نفس الحاجة للمناديب اللي قدّموا قبل الهجرة ومالهمش صف.

create or replace function public.submit_my_application()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    v_role text;
    v_details timestamptz;
    v_missing text[];
begin
    select role into v_role from public.profiles where id = auth.uid();

    if v_role in ('shop', 'cook') then
        select details_at into v_details
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = auth.uid())
         order by created_at limit 1;
    elsif v_role = 'courier' then
        select details_at into v_details
          from public.couriers where profile_id = auth.uid();
    else
        return jsonb_build_object('ok', false, 'reason', 'NOT_APPLICABLE');
    end if;

    v_missing := public.my_missing_documents();

    if v_details is null then
        return jsonb_build_object('ok', false, 'reason', 'DETAILS_MISSING', 'missing', to_jsonb(v_missing));
    end if;
    if array_length(v_missing, 1) is not null then
        return jsonb_build_object('ok', false, 'reason', 'DOCUMENTS_MISSING', 'missing', to_jsonb(v_missing));
    end if;

    if v_role in ('shop', 'cook') then
        update public.shops set submitted_at = now()
         where id in (select shop_id from public.shop_members where profile_id = auth.uid())
           and submitted_at is null;
    else
        update public.couriers set submitted_at = now()
         where profile_id = auth.uid() and submitted_at is null;

        -- الطلب في الطابور: الدرفت يتحوّل pending، ولو مفيش صف خالص يتعمل واحد.
        update public.courier_applications
           set status = 'pending', submitted_at = coalesce(submitted_at, now())
         where profile_id = auth.uid() and status = 'draft';

        insert into public.courier_applications (profile_id, vehicle_type, status, submitted_at)
        select c.profile_id, coalesce(c.vehicle_type, 'bicycle'), 'pending', now()
          from public.couriers c
         where c.profile_id = auth.uid()
           and not exists (
             select 1 from public.courier_applications a where a.profile_id = auth.uid()
           );
    end if;

    return jsonb_build_object('ok', true);
end $function$;

-- المناديب اللي قدّموا قبل الهجرة ومالهمش صف في الطابور.
insert into public.courier_applications (profile_id, vehicle_type, status, submitted_at)
select c.profile_id, coalesce(c.vehicle_type, 'bicycle'), 'pending',
       coalesce(c.submitted_at, now())
  from public.couriers c
 where c.submitted_at is not null
   and c.review_status = 'pending'
   and not exists (
     select 1 from public.courier_applications a where a.profile_id = c.profile_id
   );
