-- 0158: التسوية ما تقفلش سطور أوردر لسه شغال
--
-- ليه: ops_settle_courier_cash كانت بتقفل كل السطور المفتوحة للمندوب. لو معاه
-- أوردر جاري (محصّل من عميل ودافع لمحل)، السطور دي هي السجل الوحيد لفلوس في
-- جيبه، وقفلها بيخلي النظام يفتكر حسابه اتظبط وهو لسه ماسك الفلوس. بعد كده
-- مفيش سطر يقفل وقت ما يخلص الأوردر.
--
-- القاعدة: التسوية بتقفل بس السطور اللي على أوردر خلص (delivered/cancelled/failed).
-- اللي على أوردر شغال بيفضل مفتوح، وبيبان في رصيده إن معاه شغل جاري.

create or replace function public.ops_settle_courier_cash(p_courier_id uuid)
returns bigint
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_cash  bigint;
    v_owed  bigint;
    v_rows  integer;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    -- اللي في إيده على أوردرات خلصت (بيسلّمه) ناقص اللي له عند المنصة.
    select coalesce(sum(case when kind = 'courier_paid_shop' then amount_cents
                             when kind = 'courier_collected_customer' then -amount_cents
                             else 0 end), 0)
      into v_cash
      from public.cash_ledger l
     where l.courier_id = p_courier_id
       and l.status = 'open'
       and not l.platform_borne
       and (l.order_id is null or exists (
             select 1 from public.orders o
              where o.id = l.order_id
                and o.status in ('delivered', 'cancelled', 'failed')));

    select coalesce(sum(l.amount_cents), 0)
      into v_owed
      from public.cash_ledger l
     where l.courier_id = p_courier_id
       and l.status = 'open'
       and l.platform_borne
       and (l.order_id is null or exists (
             select 1 from public.orders o
              where o.id = l.order_id
                and o.status in ('delivered', 'cancelled', 'failed')));

    update public.cash_ledger l
       set status = 'settled', settled_at = now(), settled_by = auth.uid()
     where l.courier_id = p_courier_id
       and l.status = 'open'
       and (l.order_id is null or exists (
             select 1 from public.orders o
              where o.id = l.order_id
                and o.status in ('delivered', 'cancelled', 'failed')));
    get diagnostics v_rows = row_count;

    return v_cash - v_owed;
end $function$;
