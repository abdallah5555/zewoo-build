-- 0220: المنصة بتدفع refund للعميل، وبعدين بتخصم من المحل.
--
-- القرار التامن: العميل مبيستناش المحل يرجّعله فلوسه. المنصة بترجّعهاله،
-- والمنصة بعدين بتخصم نفس المبلغ من اللي ليها عند المحل. المحل ما بيقعدش
-- ماسك فلوس أوردر اتلغى، والعميل ما بيقعدش يستنى.
--
-- اللي بيتضاف:
--   * جدول shop_charges: كل مبلغ دفعته المنصة بدل المحل، سطر بحاله، مفتوح
--     لحد ما يتخصم. مفيش سطرين لنفس السبب على نفس الأوردر (unique).
--   * _shop_charge_platform_refund: بتتنده من _refund_shop_payment، بتسجل
--     المبلغ اللي المنصة دفعته للعميل على المحل ده.
--   * shop_charges_open_cents / shop_charges_summary: اللي الشاشة بتقراه.
--
-- اللي مش بيتغيّر: الحالة اللي العميل بيشوفها (payment_status = refunded)،
-- ومسار الكاش، والليدجر بتاع المندوب. الجدول جديد ومفيش عمود قديم اتغيّر.

create table if not exists public.shop_charges (
    id             uuid primary key default gen_random_uuid(),
    shop_id        uuid not null references public.shops(id) on delete cascade,
    order_id       uuid references public.orders(id) on delete set null,
    order_shop_id  uuid references public.order_shops(id) on delete set null,
    kind           text not null,
    amount_cents   integer not null check (amount_cents > 0),
    status         text not null default 'open' check (status in ('open', 'settled', 'waived')),
    note           text,
    created_at     timestamptz not null default now(),
    settled_at     timestamptz,
    settled_by     uuid
);

comment on table public.shop_charges is
    'فلوس دفعتها المنصة بدل المحل (زي refund لأوردر اتلغى). بتتخصم من مستحقات المحل.';

-- نفس السبب على نفس الأوردر مرة واحدة بس: إلغاء يتكرر ما يبقاش دين مرتين.
create unique index if not exists shop_charges_once_per_reason
    on public.shop_charges (order_shop_id, kind)
 where order_shop_id is not null;

create index if not exists shop_charges_shop_open_idx
    on public.shop_charges (shop_id, status);

alter table public.shop_charges enable row level security;

drop policy if exists shop_charges_shop_read on public.shop_charges;
create policy shop_charges_shop_read on public.shop_charges
    for select using (
        exists (select 1 from public.shop_members sm
                 where sm.shop_id = shop_charges.shop_id and sm.profile_id = auth.uid())
        or public.is_ops()
    );

-- مفيش كتابة من التطبيق: السطور بتتكتب من الدوال بس (security definer).

-- ── تسجيل اللي المنصة دفعته على المحل ────────────────────────────────────
create or replace function public._shop_charge_platform_refund(p_order_shop_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_os     public.order_shops;
    v_shop   uuid;
    v_amount integer;
begin
    select * into v_os from public.order_shops where id = p_order_shop_id;
    if not found then return 0; end if;

    v_shop := v_os.shop_id;
    if v_shop is null then return 0; end if;

    select amount_cents into v_amount
      from public.payments where order_shop_id = p_order_shop_id limit 1;
    if coalesce(v_amount, 0) <= 0 then return 0; end if;

    insert into public.shop_charges (shop_id, order_id, order_shop_id, kind, amount_cents, note)
    values (v_shop, v_os.order_id, p_order_shop_id, 'refund_advanced', v_amount,
            'المنصة رجّعت للعميل؛ المبلغ بيتخصم من مستحقات المحل')
    on conflict (order_shop_id, kind) where order_shop_id is not null do nothing;

    return v_amount;
end $function$;

revoke all on function public._shop_charge_platform_refund(uuid) from public;
revoke all on function public._shop_charge_platform_refund(uuid) from anon;
revoke all on function public._shop_charge_platform_refund(uuid) from authenticated;

-- ── _refund_shop_payment: نفس السلوك + السطر على المحل ────────────────────
create or replace function public._refund_shop_payment(p_order_shop_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop public.order_shops;
    v_paid integer;
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then return; end if;
    if v_shop.payment_method <> 'wallet' then return; end if;
    if v_shop.payment_status not in ('transfer_claimed', 'transfer_confirmed') then return; end if;

    update public.order_shops set payment_status = 'refunded' where id = p_order_shop_id;
    update public.payments
       set status = 'refunded', refunded_at = now(), refunded_by = auth.uid(),
           note = coalesce(nullif(note, ''), 'refund recorded: the order ended before delivery')
     where order_shop_id = p_order_shop_id;

    -- العميل بياخد فلوسه من المنصة، والمحل بيبقى عليه المبلغ.
    v_paid := public._shop_charge_platform_refund(p_order_shop_id);

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role,
                                     event, from_state, to_state, note)
    values (v_shop.order_id, p_order_shop_id, auth.uid(), public.my_role(),
            'payment_refund_recorded', v_shop.payment_status, 'refunded',
            format('refund recorded: the order ended before delivery · platform paid %s · charged to the shop',
                   coalesce(v_paid, 0)));
end $function$;

-- ── اللي الشاشة بتقراه ────────────────────────────────────────────────────
create or replace function public.shop_charges_open_cents(p_shop_id uuid)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(amount_cents), 0)::integer
      from public.shop_charges
     where shop_id = p_shop_id and status = 'open';
$function$;

create or replace function public.shop_charges_summary(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_open_cents  integer;
    v_open_count  integer;
    v_last        timestamptz;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if not exists (select 1 from public.shop_members sm
                    where sm.shop_id = p_shop_id and sm.profile_id = auth.uid())
       and not public.is_ops() then
        raise exception 'NOT_A_SHOP_MEMBER';
    end if;

    select coalesce(sum(amount_cents), 0)::integer, count(*), max(created_at)
      into v_open_cents, v_open_count, v_last
      from public.shop_charges
     where shop_id = p_shop_id and status = 'open';

    return jsonb_build_object(
        'open_cents', v_open_cents,
        'open_count', v_open_count,
        'last_at',    v_last);
end $function$;

revoke all on function public.shop_charges_open_cents(uuid) from public;
revoke all on function public.shop_charges_open_cents(uuid) from anon;
grant execute on function public.shop_charges_open_cents(uuid) to authenticated;

revoke all on function public.shop_charges_summary(uuid) from public;
revoke all on function public.shop_charges_summary(uuid) from anon;
grant execute on function public.shop_charges_summary(uuid) to authenticated;
