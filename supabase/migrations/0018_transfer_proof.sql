-- ============================================================
-- ٠٠١٨ — إثبات تحويل المحفظة
-- العميل بيسجل رقم عملية التحويل مع المبلغ، والمحل بيأكد على أساسه.
-- ============================================================
alter table public.payments
    add column if not exists transfer_reference text,
    add column if not exists transfer_note text;

comment on column public.payments.transfer_reference is
    'رقم عملية التحويل اللي العميل كتبه بنفسه، بيتحفظ زي ما كتبه.';
comment on column public.payments.transfer_note is
    'ملاحظة اختيارية من العميل على التحويل.';

-- العميل بيسجل التحويل مع رقم العملية، مش بس بيدوس زرار
create or replace function public.payment_claim_transfer(
    p_order_shop_id uuid,
    p_reference text,
    p_note text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_ref   text := btrim(coalesce(p_reference, ''));
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    if v_order.customer_id <> auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_shop.payment_method <> 'wallet' then raise exception 'NOT_A_TRANSFER_SHOP'; end if;
    if length(v_ref) < 4 then raise exception 'REFERENCE_REQUIRED'; end if;
    if length(v_ref) > 40 then raise exception 'BAD_REFERENCE'; end if;
    if v_ref !~ '^[0-9A-Za-z /._-]+$' then raise exception 'BAD_REFERENCE'; end if;
    if v_shop.payment_status = 'transfer_confirmed' then raise exception 'ALREADY_CONFIRMED'; end if;
    if v_shop.payment_status not in ('unpaid', 'transfer_claimed') then
        raise exception 'PAYMENT_ALREADY_%', v_shop.payment_status;
    end if;

    update public.order_shops set payment_status = 'transfer_claimed'
     where id = p_order_shop_id;

    insert into public.payments (order_id, order_shop_id, method, status, amount_cents,
                                 claimed_at, transfer_reference, transfer_note)
    values (v_order.id, p_order_shop_id, 'wallet', 'transfer_claimed', v_shop.subtotal_cents,
            now(), v_ref, nullif(btrim(coalesce(p_note, '')), ''))
    on conflict (order_shop_id) do update
        set status = 'transfer_claimed',
            claimed_at = now(),
            transfer_reference = excluded.transfer_reference,
            transfer_note = excluded.transfer_note;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state)
    values (v_order.id, p_order_shop_id, auth.uid(), public.my_role(),
            'transfer_claimed', v_shop.payment_status, 'transfer_claimed');
end $$;

drop function if exists public.payment_claim_transfer(uuid);
grant execute on function public.payment_claim_transfer(uuid, text, text) to authenticated;

-- اللي ليه حق يشوف إثبات التحويل: صاحب الأوردر، المحل، المندوب اللي على الأوردر، والتشغيل
create or replace function public.order_shop_payment(p_order_shop_id uuid)
returns table (
    payment_method    text,
    payment_status    text,
    transfer_reference text,
    transfer_note     text,
    claimed_at        timestamptz,
    confirmed_at      timestamptz,
    amount_cents      integer)
language sql security definer set search_path = public, pg_temp
as $$
    select os.payment_method,
           os.payment_status,
           p.transfer_reference,
           p.transfer_note,
           p.claimed_at,
           p.confirmed_at,
           os.subtotal_cents
      from public.order_shops os
      join public.orders o on o.id = os.order_id
      left join public.payments p on p.order_shop_id = os.id
     where os.id = p_order_shop_id
       and (o.customer_id = auth.uid()
            or public.is_shop_member(os.shop_id)
            or o.courier_id = auth.uid()
            or public.my_role() = 'ops');
$$;

grant execute on function public.order_shop_payment(uuid) to authenticated;
