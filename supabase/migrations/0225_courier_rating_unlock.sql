-- 0225: عتبة ٤.٥ للمندوب، مش للمحل. وده تصحيح لـ٠٢٤٤.
--
-- سؤاله كان عن تقييم المندوب، واللي بيفتحه هو عدد الأوردرات اللي ماسكها في
-- نفس الوقت. كلامه: «لا 4.5 ده يفتحلو كل الميزات». يعني العتبة ٤.٥ (مش ٤)،
-- وفوقها المندوب فاتح كل حاجة، وتحتها شغال بس محدود.
--
-- اللي موجود بالفعل في الداتابيز: سلّم تقييم على السعة.
--   courier_base_capacity: ٣ أوردرات أول ٧ أيام، ٥ بعد ٧ أيام، ١٠ بعد ٣٠ يوم.
--   courier_capacity_for: ٤.٥+ = ١٠٠٪ من السعة، ٤.٠+ = ٧٥٪، ٣.٥+ = ٥٠٪،
--   أقل = ٣٠٪. يعني العتبة ٤.٥ كانت موجودة أصلاً كأعلى درجة.
--
-- اللي كان غلط: المندوب الجديد rating_avg بيبدأ ٥.٠٠ وrating_count = ٠،
-- فبياخد ١٠٠٪ من غير ما حد قيّمه. الصح إنه يشتغل على السعة الافتراضية (٣)،
-- وهي نفس اللي كان بياخدها فعلاً — بس تبقى صريحة مش صدفة.
--
-- ومفيش حد تاني على المندوب بيتفتح بالتقييم: fee_blocked وis_suspended
-- جزاءات (فلوس مستحقة أو إيقاف من ops)، ودي مش ميزة يفتحها التقييم.

-- ٠٢٤٤ اتحطت على المحل، وده موضوع غلط. بنشيلها عشان ما تبقاش بوابة مضللة.
drop function if exists public._shop_rating_unlocks(uuid);

-- ── العتبة للمندوب ─────────────────────────────────────────────────────────
create or replace function public._courier_rating_unlocks(p_courier_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select case
        when c.rating_count is null or c.rating_count < 3 then false
        else c.rating_avg >= 4.5
    end
    from public.couriers c
    where c.profile_id = p_courier_id;
$function$;

revoke all on function public._courier_rating_unlocks(uuid) from public;
grant execute on function public._courier_rating_unlocks(uuid) to authenticated;

comment on function public._courier_rating_unlocks(uuid) is
    '٤.٥ يفتح كل الميزات للمندوب. من غير ٣ تقييمات = false (محدود، بس شغال).';

-- ── السعة: من غير تقييم = السعة الافتراضية ────────────────────────────────
create or replace function public.courier_capacity_for(p_first_order_at timestamptz, p_rating numeric)
returns integer
language sql
stable
as $function$
    select greatest(1, case
        -- من غير تقييم (أو أقل من ٣ تقييمات): السعة الافتراضية كاملة.
        when p_rating is null then b
        when p_rating >= 4.5 then b
        when p_rating >= 4.0 then floor(b * 0.75)::integer
        when p_rating >= 3.5 then floor(b * 0.50)::integer
        else floor(b * 0.30)::integer
    end)
    from (select public.courier_base_capacity(p_first_order_at) as b) t;
$function$;

-- التقييم بيتحسب من courier_ratings. لو مفيش ولا تقييم، بنبعت null مش ٥.٠.
create or replace function public.refresh_courier_rating()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_avg   numeric;
    v_count integer;
    v_first timestamptz;
begin
    select round(avg(stars), 2), count(*) into v_avg, v_count
    from (select stars from public.courier_ratings
          where courier_id = new.courier_id
          order by created_at desc limit 50) t;

    select first_order_at into v_first
    from public.couriers where profile_id = new.courier_id;

    update public.couriers
       set rating_avg = coalesce(v_avg, 5.00),
           rating_count = v_count,
           capacity_stops = public.courier_capacity_for(
               v_first,
               case when v_count >= 3 then coalesce(v_avg, 5.00) else null end)
     where profile_id = new.courier_id;
    return new;
end $function$;
