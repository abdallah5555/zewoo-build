-- 0226: أرضية للسعة — المندوب اللي اتقيّم ما ينزلش تحت سعة المندوب الجديد.
--
-- كلامه: المندوب اللي اتقيّم ما ياخدش أوردرات أقل من المندوب الجديد، والأرضية
-- هي اللي المندوب اللي مالوش تقييم بياخده في نفس المدة. الأرضية =
-- courier_base_capacity للمدة نفسها. مفيش تغيير في ٣/٥/١٠ ولا في عتبة ٤.٥.
--
-- أثر لازم يتقرا: ٤.٥ أصلاً = ١٠٠٪ من نفس الأساس، فالأرضية دي بتخلي ٤.٥
-- والمندوب اللي مالوش تقييم والمندوب ٤.٠ كلهم نفس الرقم في نفس المدة. يعني
-- التقييم تحت ٤.٥ مبقاش بينقص السعة، والباقي اللي بيفتحه ٤.٥ هو باقي الميزات.

create or replace function public.courier_capacity_for(p_first_order_at timestamptz, p_rating numeric)
returns integer
language sql
stable
as $function$
    select greatest(1, b, case
        when p_rating is null then b
        when p_rating >= 4.5 then b
        when p_rating >= 4.0 then floor(b * 0.75)::integer
        when p_rating >= 3.5 then floor(b * 0.50)::integer
        else floor(b * 0.30)::integer
    end)
    from (select public.courier_base_capacity(p_first_order_at) as b) t;
$function$;

comment on function public.courier_capacity_for(timestamptz, numeric) is
    'السعة = سلّم التقييم، وبحد أدنى سعة المندوب اللي مالوش تقييم في نفس المدة.';
