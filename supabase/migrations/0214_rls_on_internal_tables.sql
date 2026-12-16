-- 0214: تفعيل RLS على التلات جداول الداخلية اللي كانت من غير حماية.
--
-- المشكلة: availability_nudges و daily_nudges و dispatch_stages مفيهمش RLS
-- خالص. النهاردة مأمنين بسبب منع الصلاحية بس (service_role لوحده)، وده أمان
-- بالصدفة: أول ما حد يدّي authenticated صلاحية select على واحد منهم، الجدول
-- كله بيتفتح لأن مفيش policy يقع عليها.
--
-- الحل: RLS يتفعّل ومفيش policy — يعني الرفض يبقى القاعدة مش الاستثناء، وأي
-- صلاحية مستقبلية تفضل محتاجة policy صريحة.
--
-- اللي بيقراهم: دوال security definer ملك postgres (_nudge_allowed،
-- _nudge_couriers_for_order، dispatch_clock، order_keep_waiting،
-- send_daily_nudges). صاحب الجدول مش بيخضع للـRLS، فالقراءة دي ما بتتأثرش.
alter table public.availability_nudges enable row level security;
alter table public.daily_nudges        enable row level security;
alter table public.dispatch_stages     enable row level security;
