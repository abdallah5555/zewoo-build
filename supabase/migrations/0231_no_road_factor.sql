-- 0231: شيل معامل الطريق (١.٣٠) من حساب التوصيل.
--
-- قراره، بكلامه: احنا خلّينا المندوب بيشيل أكتر من أوردر، فمش خسارة عليه،
-- وضرب المسافة في ١.٣٠ معناه إننا بنرفّع السعر على العميل.
--
-- اللي بيتغيّر: chargeable_km = GREATEST(1, CEIL(straight_km)) وبس. التقريب
-- لفوق لسه موجود زي ما هو (هو ما طلبش تغييره، والسؤال عنه مفتوح لوحده)،
-- والأجرة زي ما هي: GREATEST(2100, 1500 + 600 × chargeable_km)، والمندوب
-- بياخد الأجرة كلها، وسقف الطريق ١٢ كم زي ما هو.
--
-- الأرقام الجديدة: لحد ١ كم = ٢١ · لحد ٢ كم = ٢٧ · لحد ٣ = ٣٣ · ٥ كم = ٤٥ ·
-- ٧ كم = ٥٧ (كانت ٧٥) · ١٢ كم = ٨٧ (كانت ١١١).
--
-- العمود zones.road_factor كان بيستخدم في مكان واحد بس: chargeable_km.
-- الأربع دوال التانية (_order_quote, _recompute_order_fee, _parcel_quote,
-- _buy_for_me_quote) كانت بتنقل قيمته في fee_rule للمعلومة، فبيتصفّر هنا لكل
-- منطقة (١.٠٠) عشان مفيش حتة في التطبيق تفضل تقول ١.٣٠ على سعر مش ضارب فيها.
-- العمود نفسه بيفضل، ومكتوب عليه إنه مش داخل في الحساب، لحد ما يتشال في هجرة
-- لوحدها (شيله محتاج تعديل الدوال الأربع اللي بتطبع fee_rule).

create or replace function public.chargeable_km(p_zone_id uuid, p_straight_km numeric)
returns integer
language sql
stable
as $function$
    -- مفيش معامل طريق: الكيلومتر اللي على الخريطة هو الكيلومتر اللي بيتحاسب،
    -- مقرّب لفوق لكيلومتر كامل وبحد أدنى ١.
    select greatest(1, ceil(p_straight_km)::integer)
$function$;

comment on function public.chargeable_km(uuid, numeric) is
    'الكيلومتر المحسوب = CEIL(المسافة على الخريطة)، بحد أدنى ١. مفيش معامل طريق (قراره ١٥ ديسمبر).';

update public.zones set road_factor = 1.00, updated_at = now()
 where road_factor is distinct from 1.00;

alter table public.zones alter column road_factor set default 1.00;

comment on column public.zones.road_factor is
    'مش داخل في حساب التوصيل. القرار: مفيش معامل طريق، السعر = ١٥ + ٦ × الكيلومترات المقرّبة لفوق. العمود فاضل للمعلومة ولحد ما يتشال في هجرة لوحدها.';
