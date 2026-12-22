-- 0409: محفظة العميل — الرصيد بيدفع **أجرة التوصيل بس**، والمغطى بيتحوّل رصيد
-- في محفظة المندوب في نفس اللحظة.
--
-- ليه: محفظة العميل كانت موجودة كهيكل بس (wallet_entries بتقبل wallet='customer')
-- ومفيش سطر واحد بيكتب فيها. المطلوب: العميل يختار يغطي أجرة التوصيل من رصيده،
-- مش البضاعة، ولما يتستخدم المبلغ المغطى يروح لمحفظة المندوب تلقائيًا.
--
-- القرارات المهمة:
-- 1) **مفيش حساب في الكلاينت.** كل رقم (المغطى، الباقي كاش، الرصيد) بيرجع من
--    دوال هنا، والكلاينت بيعرضه زي ما هو. ممنوع أي معادلة في التطبيق.
-- 2) **الفلوس بتتحرك في لحظة التحصيل، مش قبلها.** المندوب أصلًا لازم يحصّل أجرة
--    التوصيل قبل التسليم (order_transition بيرفض التسليم من غير صف
--    courier_delivery_earning). فبدل ما ياخدها كاش، المحفظة بتدفعها: خصم من
--    العميل + نفس المبلغ رصيد للمندوب، في نفس المعاملة. مفيش فلوس معلّقة قبل
--    كده، ومفيش استرداد لو الأوردر اتلغى قبل التحصيل (مفيش حاجة اتحركت).
-- 3) **الرصيد بيتحسب وقت التحصيل، مش وقت الاختيار.** لو رصيد العميل قلّ في النص،
--    المغطى = الأقل بين الرصيد والأجرة، والباقي كاش. الأرقام دي بترجع للشاشة قبل
--    ما المندوب يدوس، فمفيش مفاجأة.
-- 4) **مفيش دفع مرتين.** مسار الكاش القديم بيرفض لو المحفظة دفعت
--    (DELIVERY_FEE_FROM_WALLET)، ونداء الدالة مرتين بيرجّع نفس الأرقام من غير
--    سطر جديد (فهارس فريدة + for update على الأوردر).
-- 5) **لو الأوردر اتقفل بعد ما المحفظة دفعت** (المندوب حصّل وبعدين الأوردر فشل
--    أو اتلغى) الفلوس بترجع للعميل تلقائيًا من المنصة، والمندوب بيفضل له رصيده
--    زي ما بيحصل في الكاش (المنصة هي اللي بتتحمل، مش العميل).
--
-- البوابة wallet_is_open() لسه مقفولة لحد 2027-03-01، فالميزة بتتكتب وتتختبر
-- وتبقى نايمة لحد التاريخ ده — زي باقي المحفظة.

-- ── اختيار العميل: الأوردر ده مغطّى من المحفظة ولا لأ ────────────────────────
create table if not exists public.order_wallet_cover (
    order_id    uuid primary key references public.orders(id) on delete cascade,
    customer_id uuid not null references public.profiles(id),
    created_at  timestamptz not null default now()
);

create index if not exists order_wallet_cover_customer_idx
    on public.order_wallet_cover (customer_id);

alter table public.order_wallet_cover enable row level security;

-- القراءة: العميل صاحب الأوردر، مندوبه، والأوبس. الكتابة من الدوال بس (definer).
drop policy if exists order_wallet_cover_read on public.order_wallet_cover;
create policy order_wallet_cover_read on public.order_wallet_cover
    for select to authenticated
    using (
        customer_id = auth.uid()
        or public.is_ops()
        or exists (select 1 from public.orders o
                    where o.id = order_wallet_cover.order_id
                      and o.courier_id = auth.uid())
    );

-- ── رصيد العميل: نفس تعريف my_wallet بالحرف (كل السطور، بالإشارة) ────────────
-- دالة داخلية: بتاخد أي عميل، فمش متاحة للكلاينت (revoke تحت).
create or replace function public._customer_wallet_balance_cents(p_customer_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select coalesce(sum(e.direction * e.amount_cents), 0)::integer
      from public.wallet_entries e
     where e.wallet = 'customer'
       and e.customer_id = p_customer_id
$fn$;

-- ── حالة التغطية: كل الأرقام اللي الشاشة بتعرضها، محسوبة هنا ────────────────
create or replace function public.order_wallet_cover_state(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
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

    -- اللي اتدفع فعلًا من المحفظة على الأوردر ده (خصم العميل)
    select coalesce(sum(e.amount_cents), 0)::integer into v_paid
      from public.wallet_entries e
     where e.wallet = 'customer'
       and e.customer_id = v_order.customer_id
       and e.kind = 'credit'
       and e.direction = -1
       and e.order_id = p_order_id;

    -- اللي اتحصّل كاش (باقي الأجرة لما الرصيد ما غطاش)
    select coalesce(sum(l.amount_cents), 0)::integer into v_cash
      from public.cash_ledger l
     where l.order_id = p_order_id
       and l.kind = 'courier_collected_delivery';

    if v_paid > 0 then
        v_covered := v_paid;                                  -- اللي اتحرك فعلًا
    elsif v_cover.order_id is not null then
        v_covered := least(v_balance, v_order.delivery_fee_cents);  -- اللي هيتحرك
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

-- ── العميل بيختار (أو بيلغي الاختيار) ──────────────────────────────────────
create or replace function public.customer_set_wallet_cover(p_order_id uuid, p_cover boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_order   public.orders;
    v_balance integer;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id <> auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.status in ('cancelled', 'failed', 'delivered') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    if not coalesce(p_cover, false) then
        delete from public.order_wallet_cover where order_id = p_order_id;
        return public.order_wallet_cover_state(p_order_id);
    end if;

    if not public.wallet_is_open() then raise exception 'WALLET_NOT_ACTIVE'; end if;
    if v_order.delivery_fee_cents <= 0 then raise exception 'NO_DELIVERY_FEE'; end if;

    -- بعد ما الأجرة اتدفعت (كاش أو محفظة) الاختيار مش بيغيّر حاجة
    if exists (select 1 from public.cash_ledger l
                where l.order_id = p_order_id
                  and l.kind = 'courier_collected_delivery')
       or exists (select 1 from public.wallet_entries e
                   where e.order_id = p_order_id
                     and e.wallet = 'customer'
                     and e.kind = 'credit'
                     and e.direction = -1) then
        raise exception 'DELIVERY_FEE_ALREADY_PAID';
    end if;

    v_balance := public._customer_wallet_balance_cents(auth.uid());
    if v_balance <= 0 then raise exception 'NO_WALLET_BALANCE'; end if;

    insert into public.order_wallet_cover (order_id, customer_id)
    values (p_order_id, auth.uid())
    on conflict (order_id) do nothing;

    return public.order_wallet_cover_state(p_order_id);
end $fn$;

-- ── التحصيل من المحفظة (المندوب بيناديها بدل مسار الكاش) ───────────────────
-- نفس حراسة courier_collect_delivery_fee بالحرف، وبيتكتب نفس صفوف الكاش
-- (courier_delivery_earning مفتوح + الباقي كاش)، فباقي النظام مش حاسس بفرق.
create or replace function public.courier_collect_delivery_fee_wallet(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_order   public.orders;
    v_cover   public.order_wallet_cover;
    v_balance integer;
    v_paid    integer;
    v_covered integer;
    v_cash    integer;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.courier_id is distinct from auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.status not in ('picking_up', 'delivering') then
        raise exception 'ORDER_NOT_IN_DELIVERY_%', v_order.status;
    end if;

    select * into v_cover from public.order_wallet_cover where order_id = p_order_id;
    if not found then raise exception 'ORDER_NOT_WALLET_COVERED'; end if;

    -- نداء تاني (شبكة قطعت، دوسة مكررة): نفس الأرقام، مفيش سطر جديد
    select coalesce(sum(e.amount_cents), 0)::integer into v_paid
      from public.wallet_entries e
     where e.wallet = 'customer'
       and e.customer_id = v_order.customer_id
       and e.kind = 'credit'
       and e.direction = -1
       and e.order_id = p_order_id;

    if v_paid > 0 then
        select coalesce(sum(l.amount_cents), 0)::integer into v_cash
          from public.cash_ledger l
         where l.order_id = p_order_id
           and l.kind = 'courier_collected_delivery';
        return jsonb_build_object(
            'delivery_fee_cents', v_order.delivery_fee_cents,
            'from_wallet_cents',  v_paid,
            'cash_cents',         v_cash,
            'already',            true);
    end if;

    if exists (select 1 from public.cash_ledger l
                where l.order_id = p_order_id
                  and l.kind = 'courier_collected_delivery') then
        raise exception 'DELIVERY_FEE_ALREADY_COLLECTED';
    end if;

    if not public.wallet_is_open() then raise exception 'WALLET_NOT_ACTIVE'; end if;

    v_balance := public._customer_wallet_balance_cents(v_order.customer_id);
    v_covered := least(v_balance, v_order.delivery_fee_cents);
    if v_covered <= 0 then raise exception 'NO_WALLET_BALANCE'; end if;
    v_cash := v_order.delivery_fee_cents - v_covered;

    -- خصم العميل
    insert into public.wallet_entries
        (wallet, customer_id, kind, amount_cents, direction, order_id, note, created_by)
    values
        ('customer', v_order.customer_id, 'credit', v_covered, -1, p_order_id,
         'أجرة التوصيل مدفوعة من رصيد العميل', auth.uid());

    -- نفس المبلغ رصيد في محفظة المندوب
    insert into public.wallet_entries
        (wallet, courier_id, kind, amount_cents, direction, order_id, note, created_by)
    values
        ('courier', auth.uid(), 'credit', v_covered, 1, p_order_id,
         'أجرة التوصيل من محفظة العميل', auth.uid());

    -- الباقي (لو الرصيد ما غطاش الأجرة) كاش، بنفس صف التحصيل القديم
    if v_cash > 0 then
        insert into public.cash_ledger
            (order_id, courier_id, kind, amount_cents, status, settled_at, settled_by, note)
        values
            (p_order_id, auth.uid(), 'courier_collected_delivery', v_cash, 'settled', now(), auth.uid(),
             'باقي أجرة التوصيل كاش — الباقي مدفوع من محفظة العميل');
    end if;

    -- الأجر مستحق (open) لحد التسليم، زي مسار الكاش بالحرف
    insert into public.cash_ledger
        (order_id, courier_id, kind, amount_cents, status, note)
    values
        (p_order_id, auth.uid(), 'courier_delivery_earning', v_order.delivery_fee_cents, 'open',
         'أجر التوصيل مستحق — بيتقفل عند التسليم')
    on conflict (order_id) where kind = 'courier_delivery_earning' do update
       set amount_cents = excluded.amount_cents,
           note = excluded.note,
           status = case when public.cash_ledger.status = 'settled' then 'settled' else 'open' end;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'courier', 'delivery_fee_collected', 'من محفظة العميل');

    return jsonb_build_object(
        'delivery_fee_cents', v_order.delivery_fee_cents,
        'from_wallet_cents',  v_covered,
        'cash_cents',         v_cash,
        'already',            false);
end $fn$;

-- ── حاجز: لو المحفظة دفعت، مسار الكاش ما يتحصّلش تاني ──────────────────────
create or replace function public._wallet_cover_blocks_cash()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_paid integer;
    v_cash integer;
    v_fee  integer;
begin
    if new.kind <> 'courier_collected_delivery' then return new; end if;

    select coalesce(sum(e.amount_cents), 0)::integer into v_paid
      from public.wallet_entries e
     where e.order_id = new.order_id
       and e.wallet = 'customer'
       and e.kind = 'credit'
       and e.direction = -1;

    -- المحفظة ما دفعتش: المسار القديم حر زي ما هو
    if v_paid <= 0 then return new; end if;

    -- المحفظة دفعت جزء: الباقي كاش مسموح، بس مجموع (المحفظة + الكاش) ما يعديش
    -- الأجرة. أي زيادة معناها دفع مرتين على نفس الأوردر.
    select coalesce(sum(l.amount_cents), 0)::integer into v_cash
      from public.cash_ledger l
     where l.order_id = new.order_id
       and l.kind = 'courier_collected_delivery';

    select delivery_fee_cents into v_fee from public.orders where id = new.order_id;

    if v_paid + v_cash + new.amount_cents > coalesce(v_fee, 0) then
        raise exception 'DELIVERY_FEE_FROM_WALLET';
    end if;

    return new;
end $fn$;

drop trigger if exists wallet_cover_blocks_cash on public.cash_ledger;
create trigger wallet_cover_blocks_cash
    before insert on public.cash_ledger
    for each row execute function public._wallet_cover_blocks_cash();

-- ── الأوردر اتقفل بعد ما المحفظة دفعت: الفلوس بترجع للعميل ─────────────────
-- المندوب بيفضل له رصيده (زي الكاش: هو اشتغل)، والمنصة هي اللي بتتحمل.
create or replace function public._wallet_cover_refund_on_close()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_paid integer;
begin
    if new.status not in ('cancelled', 'failed') then return new; end if;
    if old.status in ('cancelled', 'failed') then return new; end if;

    select coalesce(sum(e.amount_cents), 0)::integer into v_paid
      from public.wallet_entries e
     where e.wallet = 'customer'
       and e.customer_id = new.customer_id
       and e.kind = 'credit'
       and e.direction = -1
       and e.order_id = new.id;

    if v_paid <= 0 then return new; end if;

    -- الاسترداد مرة واحدة بس (فهرس فريد على +1 لنفس الأوردر)
    insert into public.wallet_entries
        (wallet, customer_id, kind, amount_cents, direction, order_id, note)
    values
        ('customer', new.customer_id, 'credit', v_paid, 1, new.id,
         'استرداد أجرة التوصيل — الأوردر اتقفل بعد ما المحفظة دفعت (المنصة تحمّلت)')
    on conflict (order_id) where wallet = 'customer' and kind = 'credit'
                          and direction = 1 and order_id is not null
    do nothing;

    return new;
end $fn$;

drop trigger if exists wallet_cover_refund_on_close on public.orders;
create trigger wallet_cover_refund_on_close
    after update of status on public.orders
    for each row execute function public._wallet_cover_refund_on_close();

-- ── فهارس منع التكرار ──────────────────────────────────────────────────────
-- خصم واحد للعميل على الأوردر، ورصيد واحد للمندوب عليه، واسترداد واحد.
create unique index if not exists wallet_entries_one_customer_debit_per_order
    on public.wallet_entries (order_id)
    where wallet = 'customer' and kind = 'credit' and direction = -1 and order_id is not null;

create unique index if not exists wallet_entries_one_courier_credit_per_order
    on public.wallet_entries (order_id)
    where wallet = 'courier' and kind = 'credit' and direction = 1 and order_id is not null;

create unique index if not exists wallet_entries_one_customer_refund_per_order
    on public.wallet_entries (order_id)
    where wallet = 'customer' and kind = 'credit' and direction = 1 and order_id is not null;

-- ── الصلاحيات ──────────────────────────────────────────────────────────────
revoke all on function public._customer_wallet_balance_cents(uuid) from public;
revoke all on function public._customer_wallet_balance_cents(uuid) from authenticated;

revoke all on function public.order_wallet_cover_state(uuid) from public;
grant execute on function public.order_wallet_cover_state(uuid) to authenticated;

revoke all on function public.customer_set_wallet_cover(uuid, boolean) from public;
grant execute on function public.customer_set_wallet_cover(uuid, boolean) to authenticated;

revoke all on function public.courier_collect_delivery_fee_wallet(uuid) from public;
grant execute on function public.courier_collect_delivery_fee_wallet(uuid) to authenticated;
