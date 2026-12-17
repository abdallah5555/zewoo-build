-- 0319 — الحارس اللي الشاشة كانت بتوعد بيه: مطبخ بيتي مدة شهادته خلصت
-- وما رفعش شهادة = ما يستقبلش أوردرات جديدة.
--
-- الحالة قبل الهجرة: `shop_health_certificate()` بتحسب `accepts_orders`،
-- والشاشة بتقول للمطبخ «بعد شهرين ما تستقبلش أوردرات جديدة»، لكن **مفيش أي
-- حاجة في مسار الأوردر بتحترم الرقم ده** — الأوردر كان بيتقبل عادي.
--
-- الشكل: مُشغّل على `order_shops` (لأن المحل بيتربط بالأوردر هناك، مش في
-- `orders`). إضافي بالكامل: مفيش تعديل على أي دالة أوردر، ومفيش لمس للفلوس.
--
-- حدود مقصودة:
--  • المحلات العادية (restaurant) ما بتتأثرش — الشرط `seller_kind='home_kitchen'`.
--  • الأوردرات اللي اتقبلت خلاص ما بتتأثرش: المُشغّل على الإدخال بس.
--  • لو الشهادة مرفوعة (pending أو approved) → مفيش منع.

create or replace function public._order_shop_health_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  select public.shop_health_certificate(new.shop_id) into v;
  if v is null then
    return new;
  end if;
  if coalesce((v->>'required')::boolean, false)
     and not coalesce((v->>'accepts_orders')::boolean, true) then
    raise exception 'SHOP_HEALTH_CERTIFICATE_MISSING';
  end if;
  return new;
end;
$$;

drop trigger if exists order_shops_health_guard on public.order_shops;
create trigger order_shops_health_guard
  before insert on public.order_shops
  for each row execute function public._order_shop_health_guard();

comment on function public._order_shop_health_guard() is
  'يمنع أوردر جديد لمطبخ بيتي مدة شهادته الصحية خلصت وما رفعش شهادة (0319).';
