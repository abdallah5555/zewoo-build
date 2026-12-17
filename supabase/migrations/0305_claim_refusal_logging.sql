-- 0305 · تسجيل رفض «الاتجاه العكسي» — الدالة تفضل بترمي، والتطبيق بيكتب الصف
--
-- 0289 بترمي OPPOSITE_DIRECTION قبل أي كتابة، و0291 بتكتب صف الرفض وترجّع null.
-- فالجدول كان بيسجّل «الأقرب» بس، و«الاتجاه العكسي» صفر للأبد.
-- القرار: الدالة تفضل بترمي (أي نسخة قديمة على أي تليفون لازم تفضل تتصرف صح)،
-- والتطبيق يمسك الخطأ ويفك الأرقام ويكتب الصف.
--
-- الأرقام اللي في الرسالة: OPPOSITE_DIRECTION diff=177 active=2
-- عشان تتسجل، الجدول محتاج عمودين، والسياسات محتاجة مندوب يكتب صفه هو بس.

alter table public.courier_claim_refusals
  add column if not exists diff_degrees numeric,
  add column if not exists active_orders integer;

comment on column public.courier_claim_refusals.diff_degrees is
  'فرق الاتجاه بالدرجات بين محل الأوردر الشغال ومحل السلة المرفوضة (OPPOSITE_DIRECTION).';
comment on column public.courier_claim_refusals.active_orders is
  'كام أوردر شغال كان مع المندوب وقت الرفض.';

-- مندوب يكتب صفه هو بس. مفيش تعديل ولا مسح. الأوبس تقرا الكل.
drop policy if exists courier_claim_refusals_insert_own on public.courier_claim_refusals;
create policy courier_claim_refusals_insert_own on public.courier_claim_refusals
  for insert to authenticated
  with check (courier_id = auth.uid());

drop policy if exists courier_claim_refusals_ops_read on public.courier_claim_refusals;
create policy courier_claim_refusals_ops_read on public.courier_claim_refusals
  for select to authenticated
  using (public.my_role() = 'ops');

grant insert on public.courier_claim_refusals to authenticated;
