-- 0227: أرقام سعة المندوب اللي طلبها بنفسه.
--
-- كلامه: طبعًا لأ، من أول أسبوع ٥، وبعدين تزيد لحد ١٥ أو ٢٠ أوردر، لأن
-- الموتوسيكل بيشيل كتير ومينفعش المندوب يلف بأوردر واحد — ده خسارة عليه.
--
-- الأرقام:
--   أول أسبوع            ٥
--   بعد أسبوعين          ١٠
--   بعد شهر              ١٥
--   ٤.٥ بتلات تقييمات      ٢٠
--
-- مفيش درجات جديدة، ولا عتبة ٤.٥ اتغيّرت، ولا الأرضية (المندوب اللي اتقيّم
-- ما ينزلش تحت سعة المندوب الجديد) اتشالت. الدرجات القديمة (٤.٠ / ٣.٥)
-- فاضلة زي ما هي، والأرضية بترفعها للأساس، فالنتيجة: أقل من ٤.٥ = أساس
-- المدة، و٤.٥+ = ٢٠.

create or replace function public.courier_base_capacity(p_first_order_at timestamptz)
returns integer
language sql
stable
as $function$
    select case
        when p_first_order_at is null then 5
        when now() >= p_first_order_at + interval '30 days' then 15
        when now() >= p_first_order_at + interval '14 days' then 10
        else 5
    end
$function$;

comment on function public.courier_base_capacity(timestamptz) is
    'سعة المندوب حسب المدة: أول أسبوع ٥، بعد أسبوعين ١٠، بعد شهر ١٥.';

create or replace function public.courier_capacity_for(p_first_order_at timestamptz, p_rating numeric)
returns integer
language sql
stable
as $function$
    select greatest(1, case
        when p_rating is not null and p_rating >= 4.5 then 20
        else b
    end, case
        when p_rating is null then b
        when p_rating >= 4.5 then 20
        when p_rating >= 4.0 then floor(b * 0.75)::integer
        when p_rating >= 3.5 then floor(b * 0.50)::integer
        else floor(b * 0.30)::integer
    end)
    from (select public.courier_base_capacity(p_first_order_at) as b) t;
$function$;

comment on function public.courier_capacity_for(timestamptz, numeric) is
    '٤.٥+ = ٢٠ أوردر. أقل من كده = سعة المدة (٥/١٠/١٥) كحد أدنى.';

alter table public.couriers alter column capacity_stops set default 5;
