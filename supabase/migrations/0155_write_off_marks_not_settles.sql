-- 0155: الإلغاء بيعلّم السطر platform_borne ويسيبه مفتوح، مش بيقفله
--
-- 0153 كانت بتقفله بعلامة، وده اللي خلّى الحساب متساوي والمندوب لسه برة جيبه.
-- دلوقتي: علامة platform_borne=true، والحالة تفضل open، والتسوية هي اللي
-- بتقفله وبتسجل مين صرف. وكل التشديد اللي في 0153 فاضل زي ما هو (مفيش إطفاء
-- لوقفة مش مدفوعة، ولا لوقفة فلوسها اترجّعت).

create or replace function public._write_off_cancelled_shop_cash(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_count integer := 0;
begin
    with paid as (
        select l.order_shop_id
          from public.cash_ledger l
         where l.order_id = p_order_id
           and l.kind = 'courier_paid_shop'
           and l.status = 'open'
           and l.order_shop_id is not null
    ), marked as (
        update public.cash_ledger l
           set platform_borne = true,
               note = coalesce(nullif(btrim(l.note), '') || ' · ', '')
                      || 'platform_borne: order cancelled after the courier paid the shop (owed to the courier until settled)'
         where l.order_id = p_order_id
           and l.status = 'open'
           and l.kind in ('courier_paid_shop', 'courier_collected_customer')
           and l.order_shop_id is not null
           and l.order_shop_id in (select order_shop_id from paid)
           and not exists (
                select 1 from public.order_shops os
                 where os.id = l.order_shop_id
                   and (os.refund_returned_at is not null or os.payment_status = 'refunded'))
        returning 1
    )
    select count(*) into v_count from marked;
    return v_count;
end $function$;

revoke all on function public._write_off_cancelled_shop_cash(uuid) from public, anon, authenticated;
