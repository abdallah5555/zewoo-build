-- `cancelled_at` كان بيفضل null لما الإلغاء بيجي بصبب مكتوب.
--
-- السبب: تريجر `_copy_cancel_reason` بيحط `cancelled_at` **جوه** شرط
-- «new.cancel_reason is null». و`_system_cancel_order` بيكتب `cancel_reason` في
-- نفس التحديث، فالشرط بيبقى false والوقت ما بيتكتبش. النتيجة: أي إلغاء من
-- شاشة الأوبس أو من مسار النظام بيطلع صف بلا وقت إلغاء.
--
-- مفيش استعلام بيفلتر على `cancelled_at` (اتأكدت)، فده مش بيغيّر حالة أي حاجة؛
-- بس شاشة الأوردر عند الأوبس بتطبع الوقت ده، وكانت بتطلع فاضي.
--
-- الوقت بيتكتب دلوقتي في كل إلغاء/فشل، والسبب بيتنسخ زي ما هو.

create or replace function public._copy_cancel_reason()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_reason text;
begin
    if new.status in ('cancelled', 'failed')
       and old.status is distinct from new.status then
        -- الوقت دايماً، حتى لو السبب مكتوب بالفعل.
        new.cancelled_at := coalesce(new.cancelled_at, now());
        if new.cancel_reason is null then
            select os.reject_reason into v_reason
              from public.order_shops os
             where os.order_id = new.id
               and os.status = 'rejected'
               and os.reject_reason is not null
             order by os.position
             limit 1;
            if v_reason is not null then
                new.cancel_reason := v_reason;
            end if;
        end if;
    end if;
    return new;
end;
$$;

-- تعبئة اللي فات: الأوردرات الملغية اللي ملهاش وقت، بناخد `closed_at` وإلا
-- `updated_at`. مفيش صف بيتغيّر حالته — العمود الفاضي بس بيتملى.
update public.orders
   set cancelled_at = coalesce(closed_at, updated_at, now())
 where status in ('cancelled', 'failed')
   and cancelled_at is null;
