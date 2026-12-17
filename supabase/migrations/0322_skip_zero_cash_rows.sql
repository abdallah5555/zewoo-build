-- 0322 — صف كاش بمبلغ صفر ما يتكتبش.
--
-- الطرد مالهوش تمن أكل (subtotal = 0)، فـ`_collect_cash_stop` كانت بتكتب
-- `courier_collected_customer` بمبلغ ٠ مفتوح للأبد. النتيجة: كل طرد بيسيب
-- صف مفتوح وهمي في دفتر الكاش، وعدّاد «دفتر مفتوح» بيكبر بصفوف ملهاش وجود.
--
-- الإصلاح: الإدخال بيتخطى لما المبلغ صفر. باقي الدالة زي ما هي، وصفحة
-- `payments` بتفضل تتكتب (الحالة اللي الشاشة بتقراها).

CREATE OR REPLACE FUNCTION public._collect_cash_stop(p_order_shop_id uuid, p_courier_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_shop public.order_shops;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    if v_shop.payment_method <> 'cash' then return; end if;
    if v_shop.status in ('dropped', 'rejected') then return; end if;
    if v_shop.picked_up_at is null then raise exception 'STOP_NOT_PICKED_UP'; end if;

    update public.order_shops set payment_status = 'cash_collected'
     where id = p_order_shop_id;

    -- 0322: صف بمبلغ صفر ما يتكتبش. الطرد مالهوش تمن أكل، فكان بيسيب
    -- `courier_collected_customer` بمبلغ ٠ مفتوح للأبد، والدفتر يبان فيه شغل
    -- ملهوش وجود والأوبس تطارد صفوف وهمية.
    if coalesce(v_shop.subtotal_cents, 0) > 0 then
    insert into public.cash_ledger (order_id, order_shop_id, shop_id, courier_id, kind, amount_cents, note)
    values (v_shop.order_id, v_shop.id, v_shop.shop_id, p_courier_id,
            'courier_collected_customer', v_shop.subtotal_cents,
            case when v_shop.shop_id is null
                 then format('parcel pickup: %s، %s',
                             coalesce(v_shop.adhoc_shop_name, ''),
                             coalesce(v_shop.adhoc_shop_address, ''))
                 else null end)
    on conflict do nothing;
    end if;

    insert into public.payments (order_id, order_shop_id, method, status, amount_cents)
    values (v_shop.order_id, v_shop.id, 'cash', 'cash_collected', v_shop.subtotal_cents)
    on conflict (order_shop_id) do update set status = 'cash_collected';
end $function$
