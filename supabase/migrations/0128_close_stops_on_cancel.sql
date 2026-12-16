-- 0128: الأوردر الملغي يقفل صفوف المحلات معاه.
--
-- الشكوى: أوردر اتلغى تلقائي (محدش خده) وصف order_shops فضل status = 'ready'
-- بعد الإلغاء، فبورد المحل فضل شايفه في «مستني مندوب» والمندوب مش شايفه.
-- order_transition كانت بتظبط closed_at بس، ومحدش بيقرا closed_at في البورد؛
-- البورد بيقرا status.
--
-- الحل في مكان واحد بيغطي كل مسارات الإلغاء (تلقائي، عميل، أوبس، نظام):
-- تريجر على orders بعد ما الحالة تبقى cancelled أو failed بيقفل كل صف محل
-- لسه عايش (pending/accepted/preparing/ready) ويحوّله 'dropped'، وده كمان
-- بيرجّع المخزون المحجوز عن طريق تريجر المخزون الموجود.
--
-- الصفوف القديمة اللي اتلغت قبل كده ولسه مفتوحة بتتصلح مرة واحدة هنا.

begin;

create or replace function public._close_order_shops_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    update public.order_shops
       set status = 'dropped',
           closed_at = coalesce(closed_at, now())
     where order_id = new.id
       and status in ('pending', 'accepted', 'preparing', 'ready');
    return null;
exception
    when others then
        -- إقفال الصفوف ما يمنعش إلغاء الأوردر نفسه.
        return null;
end $$;

drop trigger if exists orders_close_shops_on_cancel on public.orders;
create trigger orders_close_shops_on_cancel
    after update of status on public.orders
    for each row
    when (new.status in ('cancelled', 'failed') and old.status is distinct from new.status)
    execute function public._close_order_shops_on_cancel();

-- إصلاح اللي اتلغى قبل كده.
update public.order_shops os
   set status = 'dropped',
       closed_at = coalesce(os.closed_at, now())
  from public.orders o
 where o.id = os.order_id
   and o.status in ('cancelled', 'failed')
   and os.status in ('pending', 'accepted', 'preparing', 'ready');

notify pgrst, 'reload schema';
commit;
