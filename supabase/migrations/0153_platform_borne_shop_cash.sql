-- 0153: الإلغاء من الأوبس ما يسيبش المندوب شايل فلوس المحل
--
-- نص الـbuild lane، مع تشديدين قبل التنفيذ:
--   ١) شيلنا فرع "order_shop_id is null" من الكتابة. الحقول فعلاً مش null
--      النهاردة (٠ من ٤ لسطور collected_customer، و٠ من ٦ لسطور paid_shop،
--      والكاتب الوحيد _collect_cash_stop بيبعت id الوقفة دايماً)، بس لو صف
--      تحصيل من العميل بقى من غير وقفة، الفرع ده كان هيمسح فلوس في إيد المندوب.
--      دلوقتي مفيش إطفاء غير لوقفة مدفوعة فعلاً بنفس الأوردر.
--   ٢) استثنينا الوقفات اللي اترجّع فلوسها: _refund_shop_payment مش بتلمس
--      cash_ledger، فسطر paid_shop ممكن يفضل مفتوح على وقفة ات رجّع فلوسها
--      للمندوب. إطفاؤه كان هيسامحه مرتين.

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
    ), written as (
        update public.cash_ledger l
           set status = 'settled',
               settled_at = now(),
               note = coalesce(nullif(btrim(l.note), '') || ' · ', '')
                      || 'platform_borne: order closed after the courier paid the shop'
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
    select count(*) into v_count from written;
    return v_count;
end $function$;

revoke all on function public._write_off_cancelled_shop_cash(uuid) from public, anon, authenticated;

create or replace function public.orders_write_off_shop_cash()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.status in ('cancelled', 'failed') and old.status is distinct from new.status then
        perform public._write_off_cancelled_shop_cash(new.id);
    end if;
    return new;
end $function$;

revoke all on function public.orders_write_off_shop_cash() from public, anon, authenticated;

drop trigger if exists orders_write_off_shop_cash on public.orders;
create trigger orders_write_off_shop_cash
    after update of status on public.orders
    for each row execute function public.orders_write_off_shop_cash();

-- one-off: الصفوف اللي لسه مفتوحة على أوردرات ملغية أو فاشلة. آمن يتشغّل
-- تاني: بيلمس status='open' بس، ومش بيلمس orders فمفيش لوب.
select o.code, public._write_off_cancelled_shop_cash(o.id) as rows_closed
  from public.orders o
 where o.status in ('cancelled', 'failed')
 order by o.code;

notify pgrst, 'reload schema';
