-- 0119: القاعدة النهائية — أوردر المحل بيتعرض للمندوب لما المحل يقبل، والـ
-- buy-for-me من أول ما العميل يطلبه.
--
-- 0117 كانت بتعرض أوردر المحل من لحظة الطلب، وده مش صح: خريطة المحل وتفاصيل
-- الاستلام ما بتبقاش حقيقية غير لما المحل يقبل. 0114 كانت بتستنى «جاهز»، وده
-- كمان مش صح: المندوب بيوصل بعد ما الأكل يبرد. الصح في النص: القبول.
--
-- courier_order_claimable():
--   أوردر له stop محل بحساب  -> confirmed أو ready (يعني المحل قبل)
--   أوردر مالهوش stop محل    -> placed أو confirmed أو ready (buy-for-me/parcel)
-- القايمة والكليم والبوش كلهم بيقروا منها.
--
-- البوش بنفس اللحظة: أوردر المحل بيتبعت لما يبقى confirmed (كل محلاته قبلت)،
-- والـ buy-for-me وقت الطلب. الاستلام لسه بيرفض لحد ما stop المحل يبقى ready.

begin;

create or replace function public.courier_order_claimable(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select exists (
        select 1
          from public.orders o
         where o.id = p_order_id
           and o.courier_id is null
           and case
                 when exists (select 1 from public.order_shops os
                               where os.order_id = o.id and os.shop_id is not null)
                 then o.status in ('confirmed', 'ready')
                 else o.status in ('placed', 'confirmed', 'ready')
               end
    );
$$;
revoke all on function public.courier_order_claimable(uuid) from public, anon, authenticated;

-- أوردر جديد: الـ buy-for-me بيتبعت وقت الطلب لأنه مالوش محل يستنى.
-- أوردر المحل بيتبعت من _notify_couriers_accepted تحت.
create or replace function public._notify_couriers_new_order()
returns trigger
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
begin
    if new.status <> 'placed' then return null; end if;
    if new.kind = 'shop' then return null; end if;
    perform public._push_couriers_order(new.id);
    return null;
exception
    when others then return null;
end $$;

-- المحل قبل: دلوقتي بس الأوردر بقى في القايمة، فدلوقتي بس البوش.
create or replace function public._notify_couriers_accepted()
returns trigger
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
begin
    perform public._push_couriers_order(new.id);
    return null;
exception
    when others then return null;
end $$;

drop trigger if exists orders_courier_push_accepted on public.orders;
create trigger orders_courier_push_accepted
    after update of status on public.orders
    for each row
    when (new.status = 'confirmed' and old.status is distinct from 'confirmed' and new.kind = 'shop')
    execute function public._notify_couriers_accepted();

notify pgrst, 'reload schema';
commit;
