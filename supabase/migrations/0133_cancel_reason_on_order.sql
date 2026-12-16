-- 0133: سبب الإلغاء ووقته على الأوردر نفسه، مش على صف المحل بس.
--
-- لما محل يرفض أوردر وهو المحل الوحيد في السلة، الأوردر بيتلغي. النص اللي
-- المحل كتبه كان بيتحفظ في order_shops.reject_reason بس، وorders مكانش فيه
-- أعمدة أصلًا للسبب ولا للوقت. فشاشة الأوبس ما كانتش تعرف تقول الأوردر مات
-- ليه غير لو جمعت من صفوف المحلات.
--
-- بقى: orders.cancel_reason و orders.cancelled_at، وبيتكتبوا في نفس المعاملة
-- اللي بتلغي الأوردر (now() واحدة، فالوقت هو نفس وقت صف المحل).
-- مش بنكتب فوق سبب موجود: لو الأوبس أو العميل كتب سبب، بيفضل هو.
-- واللي اتلغى قبل كده بيتظبط من صف المحل المرفوض.

begin;

alter table public.orders add column if not exists cancel_reason text;
alter table public.orders add column if not exists cancelled_at timestamptz;

create or replace function public._copy_cancel_reason()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_reason text;
begin
    if new.status in ('cancelled', 'failed')
       and old.status is distinct from new.status
       and new.cancel_reason is null then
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
        new.cancelled_at := coalesce(new.cancelled_at, now());
    end if;
    return new;
end $$;

drop trigger if exists orders_copy_cancel_reason on public.orders;
create trigger orders_copy_cancel_reason
    before update of status on public.orders
    for each row execute function public._copy_cancel_reason();

-- اللي اتلغى قبل كده.
update public.orders o
   set cancel_reason = coalesce(o.cancel_reason, x.reject_reason),
       cancelled_at = coalesce(o.cancelled_at, o.closed_at, x.closed_at, now())
  from (
        select os.order_id,
               (array_agg(os.reject_reason order by os.position))[1] as reject_reason,
               (array_agg(os.closed_at order by os.position))[1] as closed_at
          from public.order_shops os
         where os.status = 'rejected' and os.reject_reason is not null
         group by os.order_id
       ) x
 where x.order_id = o.id
   and o.status in ('cancelled', 'failed')
   and (o.cancel_reason is null or o.cancelled_at is null);

notify pgrst, 'reload schema';
commit;
