-- 0317 — كود الأوردر يتخزن على صف التحويل نفسه.
--
-- ليه: كارت «تحويلات مستنية» في شاشة المطبخ كان بيقرا `orders(code)` عن طريق
-- PostgREST. صاحب المحل مسموح له يقرا صف `order_transfers` (RLS: is_shop_member)
-- بس مش مسموح له يقرا الأوردر نفسه (ده بتاع العميل)، فالربط كان بيرجع فاضي
-- والشاشة كانت بتكتب «#—». يعني المطبخ شايف تحويل ومش عارف هو على أنهي أوردر.
--
-- الحل: نسخة ثابتة من الكود على صف التحويل وقت الإنشاء، فمش محتاجين RLS على
-- orders خالص. إضافي بالكامل: عمود جديد + تعبئة للصفوف القديمة + مُشغّل تعبئة.

alter table public.order_transfers
  add column if not exists order_code text;

update public.order_transfers t
set order_code = o.code
from public.orders o
where o.id = t.order_id and t.order_code is null;

create or replace function public._transfer_fill_order_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.order_code is null then
    select o.code into new.order_code from public.orders o where o.id = new.order_id;
  end if;
  return new;
end;
$$;

drop trigger if exists order_transfers_fill_code on public.order_transfers;
create trigger order_transfers_fill_code
  before insert on public.order_transfers
  for each row execute function public._transfer_fill_order_code();

comment on column public.order_transfers.order_code is
  'كود الأوردر وقت إنشاء التحويل — عشان المطبخ يشوفه من غير RLS على orders.';
