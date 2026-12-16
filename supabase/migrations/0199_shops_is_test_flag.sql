-- محل تجريبي مش محل حقيقي: الفلاج ده بيخفيه من قايمة العملاء بس. المحل بيفضل
-- approved و is_open زي ما هو، فالأوبس وصاحب المحل والمندوب بيكملوا شغل عليه
-- والفيلم يقدر يصوّره. القفل (is_open=false) مش حل لأنه بيكدب على حالة المحل.
alter table public.shops
  add column if not exists is_test boolean not null default false;

comment on column public.shops.is_test is
  'محل تجريبي/اختباري. بيختفي من قايمة العملاء بس؛ الأوبس وصاحب المحل والمندوب بيشوفوه عادي.';

update public.shops
   set is_test = true
 where name ~ 'اختبار|تجربة'
   and is_test is not true;
