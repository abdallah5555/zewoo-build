-- 0410: ثقب في 0409 — العميل بيختار إن رصيده يدفع التوصيل، وبعدها المندوب
-- يقدر يحصّل الأجرة كاملة كاش من المسار القديم، والمحفظة ما بتتحركش.
--
-- اللي كان بيحصل: الحاجز `_wallet_cover_blocks_cash` بيرجع على طول لو المحفظة
-- ما دفعتش (`v_paid <= 0`)، والاختيار لوحده مش دفع. النتيجة: المندوب واخد
-- الأجرة كاش، ورصيد العميل زي ما هو، والشاشة بتقول «مغطى من الرصيد» لأن
-- الحالة كانت بتقرا الاختيار مش الحركة.
--
-- الإصلاح:
--   1) فيه اختيار تغطية + المحفظة مفتوحة = مسار الكاش القديم يرفض
--      (`DELIVERY_FEE_USE_WALLET`). المندوب بيحصّل من دالة المحفظة، وهي اللي
--      بتاخد المغطى من الرصيد والباقي كاش — الباقي كاش لسه شغال، بس من مكان واحد.
--   2) الحالة بتفرّق بين «مختار» و«اتحرك»: لو الكاش اتحصّل، المغطى = 0.

create or replace function public._wallet_cover_blocks_cash()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
    v_paid  integer;
    v_cash  integer;
    v_fee   integer;
    v_cover boolean;
begin
    if new.kind <> 'courier_collected_delivery' then return new; end if;

    select coalesce(sum(e.amount_cents), 0)::integer into v_paid
      from public.wallet_entries e
     where e.order_id = new.order_id
       and e.wallet = 'customer'
       and e.kind = 'credit'
       and e.direction = -1;

    select exists (select 1 from public.order_wallet_cover c where c.order_id = new.order_id)
      into v_cover;

    if v_paid > 0 then
        select coalesce(sum(l.amount_cents), 0)::integer into v_cash
          from public.cash_ledger l
         where l.order_id = new.order_id
           and l.kind = 'courier_collected_delivery';

        select delivery_fee_cents into v_fee from public.orders where id = new.order_id;

        if v_paid + v_cash + new.amount_cents > coalesce(v_fee, 0) then
            raise exception 'DELIVERY_FEE_FROM_WALLET';
        end if;
        return new;
    end if;

    if v_cover and public.wallet_is_open() then
        raise exception 'DELIVERY_FEE_USE_WALLET';
    end if;

    return new;
end $fn$;

create or replace function public.order_wallet_cover_state(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
    v_order   public.orders;
    v_cover   public.order_wallet_cover;
    v_balance integer;
    v_paid    integer;
    v_cash    integer;
    v_covered integer;
begin
    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id <> auth.uid()
       and v_order.courier_id is distinct from auth.uid()
       and public.my_role() <> 'ops' then
        raise exception 'NOT_YOUR_ORDER';
    end if;

    select * into v_cover from public.order_wallet_cover where order_id = p_order_id;

    v_balance := public._customer_wallet_balance_cents(v_order.customer_id);

    select coalesce(sum(e.amount_cents), 0)::integer into v_paid
      from public.wallet_entries e
     where e.wallet = 'customer'
       and e.customer_id = v_order.customer_id
       and e.kind = 'credit'
       and e.direction = -1
       and e.order_id = p_order_id;

    select coalesce(sum(l.amount_cents), 0)::integer into v_cash
      from public.cash_ledger l
     where l.order_id = p_order_id
       and l.kind = 'courier_collected_delivery';

    if v_paid > 0 then
        v_covered := v_paid;
    elsif v_cover.order_id is not null and v_cash = 0 then
        v_covered := least(v_balance, v_order.delivery_fee_cents);
    else
        v_covered := 0;
    end if;

    return jsonb_build_object(
        'chosen',                 v_cover.order_id is not null,
        'wallet_active',          public.wallet_is_open(),
        'delivery_fee_cents',     v_order.delivery_fee_cents,
        'balance_cents',          v_balance,
        'covered_cents',          v_covered,
        'cash_due_cents',         greatest(0, v_order.delivery_fee_cents - v_covered - v_cash),
        'paid_from_wallet_cents', v_paid,
        'cash_collected_cents',   v_cash,
        'paid',                   v_paid + v_cash >= v_order.delivery_fee_cents and v_paid + v_cash > 0
    );
end $fn$;

revoke all on function public.order_wallet_cover_state(uuid) from public;
grant execute on function public.order_wallet_cover_state(uuid) to authenticated;
