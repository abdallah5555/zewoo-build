-- 0316 — عمود صريح: الصف ده «رفض» ولا «عدّى»؟
--
-- ليه: courier_claim_refusals بقى فيه صفوف «عدّى» كمان (زي NO_ELIGIBLE_NEARER
-- لمندوب نجح في claim)، فعمود reason لوحده ما بيفرقش بين رفض وعدّاد تدقيق.
-- main طلب ده بالحرف: «اتأكد إن reason بيفرّق بين رفض وعدّى بشكل صريح، عشان
-- العدّ ما يغلطش».
--
-- إضافي بس: عمود جديد بقيمة افتراضية، مفيش تعديل على صف موجود ولا حذف.

alter table public.courier_claim_refusals
  add column if not exists outcome text not null default 'refused';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.courier_claim_refusals'::regclass
      and conname = 'courier_claim_refusals_outcome_check'
  ) then
    alter table public.courier_claim_refusals
      add constraint courier_claim_refusals_outcome_check
      check (outcome in ('refused', 'passed'));
  end if;
end $$;

comment on column public.courier_claim_refusals.outcome is
  'refused = المندوب اترفض؛ passed = المندوب عدّى (سجل تدقيق). العدّ على refused بس.';
