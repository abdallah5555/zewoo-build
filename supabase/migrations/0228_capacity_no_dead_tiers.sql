-- 0228: شيل الدرجات الميتة من سعة المندوب.
--
-- ٠٢٢٦ حطت أرضية: المندوب اللي اتقيّم ما ينزلش تحت سعة المندوب الجديد. ومع
-- ٠٢٢٧ (٤.٥ = ٢٠)، كل درجة تحت ٤.٥ بقت بترجع للأساس، فدرجات ٤.٠ = ٧٥٪ و
-- ٣.٥ = ٥٠٪ وأقل = ٣٠٪ بقت فروع ميتة بتقرا كأنها شغالة. كود ميت بيقرا حي
-- هو اللي بيخلي اللي بعده يغيّر الرقم الغلط، فبيتشال هنا.
--
-- اللي بيفضل، بالحرف:
--   أقل من ٤.٥ (أو من غير تقييم) = سعة المدة: ٥ / ١٠ / ١٥
--   ٤.٥ و٣ تقييمات على الأقل = ٢٠

create or replace function public.courier_capacity_for(p_first_order_at timestamptz, p_rating numeric)
returns integer
language sql
stable
as $function$
    select case
        when p_rating is not null and p_rating >= 4.5 then 20
        else public.courier_base_capacity(p_first_order_at)
    end
$function$;

comment on function public.courier_capacity_for(timestamptz, numeric) is
    '٤.٥+ = ٢٠ أوردر. أقل من كده = سعة المدة (٥ / ١٠ / ١٥). مفيش درجات بينهم.';
