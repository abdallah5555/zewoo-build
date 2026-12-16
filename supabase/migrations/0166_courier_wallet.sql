-- 0165: محفظة المندوب — مصاريف الخدمة والرصيد، مقفولة كلها ورا بوابة واحدة.
--
-- المحفظة نايمة لحد التاريخ. لحد ما البوابة تفتح: مفيش رصيد بيتحسب، مفيش مصاريف
-- بتتكتب، مفيش خصم بيتطبق، والشاشات بتقول «لسه ما اشتغلتش». الحماية من إن حد
-- يفتحها بالغلط مش شرط متكرر في خمس مكان، هي دالة واحدة (wallet_is_open) كل
-- مسار بيسألها، وفوقيها trigger بيرفض أي سطر محفظة والبوابة مقفولة.
--
-- نسبة الخدمة هي نفس نسبة المنصة الموجودة أصلاً (order_commission_bps)، بس من
-- ناحية المندوب. نسبة واحدة وتاريخ واحد، فالرقمين مستحيل يختلفوا.
--
-- الحد اللي بيفصل الدفترين، وده اللي لازم يفضل مكتوب في الكود:
--   cash_ledger    = الكاش اللي في إيده وأجور المشاوير. فلوس اتحركت فعلاً.
--   wallet_entries = اللي عليه واللي ليه عند المنصة. رصيد، مش كاش.
-- سطر الأجرة في cash_ledger بيتولد «settled» لأن العميل دفعله كاش على الباب؛ يعني
-- «settled» هناك معناها العميل دفع، مش المنصة دفعت. فسطر المصاريف مش كاش، والهدية
-- اللي بتسدد مصاريف مش تحصيل، ورصيد الخصم مش فلوس مسحوبة.

-- ============================================================
-- ١. البوابة: تاريخ واحد لكل حاجة (المحفظة، النسب، الاشتراكات)
-- ============================================================

alter table public.app_settings
    add column if not exists wallet_starts_on date not null default '2027-03-01',
    -- وقف الخدمة عند ١٠٠ جنيه مستحقة، والرجوع بعد دفع ٥٠ منهم على الأقل.
    -- أرقام شغل يغيّرها، مش ثوابت في الكود.
    add column if not exists courier_fee_stop_cents integer not null default 10000,
    add column if not exists courier_fee_resume_cents integer not null default 5000;

comment on column public.app_settings.wallet_starts_on is
    'المحفظة والنسب والاشتراكات كلها بتشتغل مع بعض في التاريخ ده. قبله مفيش أي حاجة بتتكتب، مش صفر — مفيش سطر خالص.';

-- المكان الوحيد اللي بيجاوب «المحفظة شغالة ولا لأ». أي مسار بيكتب محفظة بيسأل هنا.
create or replace function public.wallet_is_open()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(current_date >= (select wallet_starts_on from public.app_settings where id), false)
$function$;

-- النسبة الفعلية دلوقتي: صفر لو البوابة مقفولة، أو مفتاح النسبة مقفول، أو النسبة صفر.
create or replace function public.commission_bps_now()
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select case
        when public.wallet_is_open()
         and s.order_commission_enabled
         and s.order_commission_bps > 0
        then s.order_commission_bps
        else 0
    end
    from public.app_settings s
    where s.id
$function$;

-- اللي الشاشات بتقراه: شغالة ولا لأ، وامتى، وحدود الوقف.
create or replace function public.wallet_state()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select jsonb_build_object(
        'active', public.wallet_is_open(),
        'starts_on', s.wallet_starts_on,
        'commission_bps_now', public.commission_bps_now(),
        'commission_bps_set', s.order_commission_bps,
        'commission_enabled', s.order_commission_enabled,
        'stop_cents', s.courier_fee_stop_cents,
        'resume_cents', s.courier_fee_resume_cents)
      from public.app_settings s
     where s.id
$function$;

alter table public.couriers
    add column if not exists fee_blocked boolean not null default false,
    add column if not exists fee_blocked_at timestamptz;

comment on column public.couriers.fee_blocked is
    'مصاريف الخدمة وصلت حد الإيقاف، فمش بياخد أوردرات لحد ما يسدد. الحقيقة بتتحسب من wallet_entries كل مرة، والعمود ده مرآة ليها.';

-- ============================================================
-- ٢. عروض المحفظة: «٢٠ مشوار = ١٠٠ جنيه» هو سطر واحد هنا
-- ============================================================

create table if not exists public.wallet_promos (
    id              uuid primary key default gen_random_uuid(),
    title           text not null,
    wallet          text not null default 'courier' check (wallet in ('courier', 'customer', 'shop')),
    threshold_trips integer not null check (threshold_trips > 0),
    amount_cents    integer not null check (amount_cents > 0),
    starts_at       timestamptz,
    ends_at         timestamptz,
    is_active       boolean not null default false,
    created_at      timestamptz not null default now()
);

-- ============================================================
-- ٣. سجل المحفظة: دفتر واحد للمندوب والعميل والمحل
-- ============================================================

create table if not exists public.wallet_entries (
    id            uuid primary key default gen_random_uuid(),
    wallet        text not null check (wallet in ('courier', 'customer', 'shop')),
    courier_id    uuid references public.profiles(id),
    customer_id   uuid references public.profiles(id),
    shop_id       uuid references public.shops(id),
    -- service_fee: مصاريف الخدمة عليه. gift: هدية عرض. credit: خصم توصيل وصل له.
    -- fee_payment: كاش دفع للمنصة من المستحق. adjustment: تصحيح يدوي من الأوبس.
    -- مفيش نوع لسحب رصيد كاش: الرصيد بيخصم مصاريف بس، وده قراره.
    kind          text not null check (kind in ('service_fee', 'gift', 'credit', 'fee_payment', 'adjustment')),
    amount_cents  integer not null check (amount_cents > 0),
    direction     smallint not null default 1 check (direction in (1, -1)),
    -- النسبة اللي السطر ده اتحسب بيها، علشان السطر يفضل مفهوم لو النسبة اتغيرت
    -- بعد كده، والفرق مايتحسبش على مشوار قديم.
    rate_bps      integer check (rate_bps is null or rate_bps between 0 and 10000),
    order_id      uuid references public.orders(id) on delete set null,
    order_shop_id uuid references public.order_shops(id) on delete set null,
    promo_id      uuid references public.wallet_promos(id),
    note          text,
    created_by    uuid references public.profiles(id),
    created_at    timestamptz not null default now(),
    constraint wallet_entries_owner_chk check (
        (wallet = 'courier'  and courier_id  is not null and customer_id is null and shop_id is null) or
        (wallet = 'customer' and customer_id is not null and courier_id  is null and shop_id is null) or
        (wallet = 'shop'     and shop_id     is not null and courier_id  is null and customer_id is null)
    )
);

-- مشوار واحد ماياخدش مصاريف خدمة مرتين، مهما اتنفذ الكود اللي بيكتبها مرتين.
create unique index if not exists wallet_entries_one_fee_per_trip
    on public.wallet_entries (order_id) where kind = 'service_fee';

-- عرض واحد مايدفعش لنفس المندوب مرتين.
create unique index if not exists wallet_entries_one_gift_per_promo
    on public.wallet_entries (courier_id, promo_id) where kind = 'gift' and promo_id is not null;

create index if not exists wallet_entries_courier_idx on public.wallet_entries (courier_id, kind);
create index if not exists wallet_entries_customer_idx on public.wallet_entries (customer_id, kind);
create index if not exists wallet_entries_shop_idx on public.wallet_entries (shop_id, kind);

-- الحماية اللي طلبها: أي مسار يحاول يكتب سطر محفظة والبوابة مقفولة بيترفض هنا،
-- حتى لو حد نسي يسأل في الدالة اللي فوق. مكان واحد، مش شرط في كل مكان.
create or replace function public._wallet_entries_gate()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    -- تصحيح الأوبس مسموح والبوابة مقفولة: ده مش تشغيل، ده تنظيف أثر تجربة،
    -- ولازم يفضل له سطر يشرح نفسه بدل ما الأرقام تتلخبط في صمت.
    if not public.wallet_is_open()
       and not (new.kind = 'adjustment' and public.my_role() = 'ops') then
        raise exception 'WALLET_NOT_ACTIVE';
    end if;
    return new;
end $function$;

drop trigger if exists wallet_entries_gate on public.wallet_entries;
create trigger wallet_entries_gate
    before insert on public.wallet_entries
    for each row
    execute function public._wallet_entries_gate();

alter table public.wallet_entries enable row level security;

-- القراءة بس: صاحب المحفظة يشوف سطوره، والأوبس يشوف الكل. الكتابة ممنوعة على
-- الكلاينت خالص؛ كل سطر بيتكتب من دالة security definer.
drop policy if exists wallet_entries_read_own on public.wallet_entries;
create policy wallet_entries_read_own on public.wallet_entries
    for select to authenticated
    using (
        public.is_ops()
        or (wallet = 'courier'  and courier_id  = auth.uid())
        or (wallet = 'customer' and customer_id = auth.uid())
        or (wallet = 'shop'     and public.is_shop_member(shop_id))
    );

revoke insert, update, delete on public.wallet_entries from anon, authenticated;

alter table public.wallet_promos enable row level security;

drop policy if exists wallet_promos_read on public.wallet_promos;
create policy wallet_promos_read on public.wallet_promos
    for select to authenticated using (true);

revoke insert, update, delete on public.wallet_promos from anon, authenticated;

-- ============================================================
-- ٤. الحساب: كل رقم بيتقرا من مكان واحد
-- ============================================================

create or replace function public._wallet_kind_total_cents(p_wallet text, p_owner uuid, p_kind text)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(e.amount_cents), 0)::integer
      from public.wallet_entries e
     where e.wallet = p_wallet
       and e.kind = p_kind
       and ((p_wallet = 'courier'  and e.courier_id  = p_owner)
         or (p_wallet = 'customer' and e.customer_id = p_owner)
         or (p_wallet = 'shop'     and e.shop_id     = p_owner))
$function$;

-- صافي الحركة بالاتجاه: ده اللي بيتقارن بصفر، مش المقدار.
create or replace function public._wallet_net_cents(p_wallet text, p_owner uuid, p_kind text)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(e.amount_cents * e.direction), 0)::integer
      from public.wallet_entries e
     where e.wallet = p_wallet
       and e.kind = p_kind
       and ((p_wallet = 'courier'  and e.courier_id  = p_owner)
         or (p_wallet = 'customer' and e.customer_id = p_owner)
         or (p_wallet = 'shop'     and e.shop_id     = p_owner))
$function$;

-- أرقام المندوب: اللي استحق عليه، اللي دفع، الهدايا، رصيد الخصم، والباقي.
-- الهدية والرصيد بيتخصموا لوحدهم من المستحق قبل ما حد يطالبه بجنيه، وده اللي
-- طلبه بالحرف. مفيش سحب: الرصيد بيخصم مصاريف بس.
create or replace function public._courier_fee_figures(p_courier_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_accrued integer;
    v_paid    integer;
    v_gifts   integer;
    v_credit  integer;
    v_total   integer;
    v_before  integer;
begin
    -- مفيش بوابة هنا: الأرقام بتتحسب من الدفتر على طول. والبوابة مقفولة الدفتر
    -- فاضي أصلاً، فالأرقام صفر لوحدها. لو اتقفلت بعد ما اتكتب سطور، السطور
    -- بتفضل ظاهرة — اللي عليه مايختفيش لأن الميزة اتقفلت.
    v_accrued := public._wallet_kind_total_cents('courier', p_courier_id, 'service_fee');
    v_paid    := public._wallet_kind_total_cents('courier', p_courier_id, 'fee_payment');
    v_gifts   := public._wallet_kind_total_cents('courier', p_courier_id, 'gift');
    -- خصم التوصيل اللي العميل ما دفعوش كاش: بيوصل رصيد في محفظته، وبيتخصم من
    -- مصاريفه زي الهدية بالظبط.
    v_credit  := public._wallet_kind_total_cents('courier', p_courier_id, 'credit');
    v_total   := v_gifts + v_credit;
    v_before  := greatest(0, v_accrued - v_paid);

    return jsonb_build_object(
        'fees_accrued_cents',  v_accrued,
        'fees_paid_cents',     v_paid,
        'gifts_cents',         v_gifts,
        'order_credit_cents',  v_credit,
        'credit_total_cents',  v_total,
        'remaining_due_cents', greatest(0, v_before - v_total),
        'credit_left_cents',   greatest(0, v_total - v_before)
    );
end $function$;

-- ============================================================
-- ٥. مصاريف الخدمة بتتكتب مع سطر الأجرة، مرة واحدة، وبتتبع مبلغه
-- ============================================================

create or replace function public._wallet_fee_sync()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_bps     integer;
    v_fee     integer;
    v_row_bps integer;
begin
    if new.amount_cents <= 0 then
        return new;
    end if;

    select e.rate_bps into v_row_bps
      from public.wallet_entries e
     where e.kind = 'service_fee' and e.order_id = new.order_id
     limit 1;

    if found then
        -- السطر الموجود بيتعدّل بنسبته هو، مش بنسبة النهاردة: مشوار قديم
        -- مايتحسبش على نسبة اتغيرت بعده.
        if coalesce(v_row_bps, 0) > 0 then
            v_fee := round(new.amount_cents::numeric * v_row_bps / 10000.0)::integer;
            if v_fee > 0 then
                update public.wallet_entries
                   set amount_cents = v_fee
                 where kind = 'service_fee' and order_id = new.order_id and amount_cents <> v_fee;
            end if;
        end if;
    else
        v_bps := public.commission_bps_now();
        if v_bps > 0 then
            v_fee := round(new.amount_cents::numeric * v_bps / 10000.0)::integer;
            if v_fee > 0 then
                insert into public.wallet_entries
                    (wallet, courier_id, kind, amount_cents, direction, rate_bps, order_id, note)
                select 'courier', new.courier_id, 'service_fee', v_fee, -1, v_bps, new.order_id,
                       format('نسبة الخدمة %s٪ من أجرة المشوار', v_bps::numeric / 100)
                 where not exists (
                    select 1 from public.wallet_entries e
                     where e.kind = 'service_fee' and e.order_id = new.order_id
                 );
            end if;
        end if;
    end if;

    perform public._wallet_award_promos(new.courier_id);
    return new;
end $function$;

drop trigger if exists wallet_fee_on_earning on public.cash_ledger;
create trigger wallet_fee_on_earning
    after insert or update of amount_cents on public.cash_ledger
    for each row
    when (new.kind = 'courier_delivery_earning')
    execute function public._wallet_fee_sync();

-- ============================================================
-- ٦. الهدايا: العرض اللي يتحقق، والهدية تنزل لوحدها
-- ============================================================

create or replace function public._wallet_award_promos(p_courier_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_promo public.wallet_promos;
    v_trips integer;
begin
    if p_courier_id is null or not public.wallet_is_open() then
        return;
    end if;

    for v_promo in
        select * from public.wallet_promos
         where wallet = 'courier' and is_active
           and (starts_at is null or now() >= starts_at)
           and (ends_at is null or now() < ends_at)
    loop
        -- المشوار بيتعد من سطر الأجرة نفسه، مش من حالة الأوردر: السطر ده بيتكتب
        -- مرة لكل مشوار اتسلّم، ووقته مش بيتأثر بترتيب تحديث الحالة.
        select count(*) into v_trips
          from public.cash_ledger l
         where l.courier_id = p_courier_id
           and l.kind = 'courier_delivery_earning'
           and (v_promo.starts_at is null or l.created_at >= v_promo.starts_at)
           and (v_promo.ends_at is null or l.created_at < v_promo.ends_at);

        if v_trips >= v_promo.threshold_trips then
            insert into public.wallet_entries
                (wallet, courier_id, kind, amount_cents, direction, promo_id, note)
            select 'courier', p_courier_id, 'gift', v_promo.amount_cents, 1, v_promo.id,
                   format('هدية العرض «%s»: %s مشوار', v_promo.title, v_promo.threshold_trips)
             where not exists (
                select 1 from public.wallet_entries e
                 where e.kind = 'gift' and e.courier_id = p_courier_id and e.promo_id = v_promo.id
             );
        end if;
    end loop;
end $function$;

-- ============================================================
-- ٧. وقف الخدمة عند ١٠٠ مستحقة، والرجوع بعد دفع ٥٠
-- ============================================================

-- الحقيقة بتتحسب من الدفتر كل مرة، والعمود fee_blocked مرآة ليها للقراءة السريعة
-- ولإنه بيمنع تشغيل نفسه تاني. الإيقاف مش بيشيل أوردر شغال من إيده: هو بس
-- ماياخدش أوردر جديد، واللي في إيده بيكمّله.
create or replace function public._courier_fee_apply_block(p_courier_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_stop    integer;
    v_resume  integer;
    v_due     integer;
    v_blocked boolean;
    v_row     public.couriers;
    v_paid_since integer;
begin
    if p_courier_id is null then return false; end if;

    select * into v_row from public.couriers where profile_id = p_courier_id for update;
    if not found then return false; end if;

    select courier_fee_stop_cents, courier_fee_resume_cents
      into v_stop, v_resume
      from public.app_settings where id;

    v_due := (public._courier_fee_figures(p_courier_id) ->> 'remaining_due_cents')::integer;

    if v_due >= v_stop then
        v_blocked := true;
    elsif not v_row.fee_blocked then
        v_blocked := false;
    else
        -- كان موقوف: بيرجع لما المستحق ينزل تحت حد الإيقاف، ويكون دفع ٥٠ على
        -- الأقل من ساعة ما اتوقف، أو مبقاش عليه حاجة خالص.
        select coalesce(sum(e.amount_cents), 0)::integer into v_paid_since
          from public.wallet_entries e
         where e.wallet = 'courier' and e.kind = 'fee_payment' and e.courier_id = p_courier_id
           and (v_row.fee_blocked_at is null or e.created_at >= v_row.fee_blocked_at);
        v_blocked := not (v_due = 0 or v_paid_since >= v_resume);
    end if;

    if v_blocked and not v_row.fee_blocked then
        update public.couriers
           set fee_blocked = true,
               fee_blocked_at = now(),
               -- بيقف استقبال أوردر جديدة فوراً، ومش قادر يشغّل نفسه وهو موقوف.
               is_available = false
         where profile_id = p_courier_id;
    elsif not v_blocked and v_row.fee_blocked then
        update public.couriers
           set fee_blocked = false,
               fee_blocked_at = null
         where profile_id = p_courier_id;
    end if;

    return v_blocked;
end $function$;

-- أي سطر جديد في محفظته بيعيد حساب الوقف: مصاريف جديدة ممكن توقفه، وهدية أو
-- دفع ممكن يرجّعه.
create or replace function public._courier_fee_after_entry()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.wallet = 'courier' and new.courier_id is not null then
        perform public._courier_fee_apply_block(new.courier_id);
    end if;
    return new;
end $function$;

drop trigger if exists wallet_entries_apply_block on public.wallet_entries;
create trigger wallet_entries_apply_block
    after insert on public.wallet_entries
    for each row
    execute function public._courier_fee_after_entry();

-- المندوب الموقوف مايشغّلش نفسه من الشاشة؛ ده اللي يخلي الوقف حقيقي مش زرار.
create or replace function public._courier_availability_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.is_available and not coalesce(old.is_available, false) and new.fee_blocked then
        raise exception 'COURIER_FEES_UNPAID';
    end if;
    return new;
end $function$;

drop trigger if exists couriers_availability_guard on public.couriers;
create trigger couriers_availability_guard
    before update of is_available on public.couriers
    for each row
    execute function public._courier_availability_guard();

-- اللي شاشته بتقراه: موقوف ولا لأ، وليه، وإيه اللي يرجّعه.
create or replace function public.courier_fee_state()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    return public._courier_fee_figures(auth.uid()) || jsonb_build_object(
        'active', public.wallet_is_open(),
        'fee_blocked', (select coalesce(fee_blocked, false) from public.couriers where profile_id = auth.uid()),
        'stop_cents', (select courier_fee_stop_cents from public.app_settings where id),
        'resume_cents', (select courier_fee_resume_cents from public.app_settings where id));
end $function$;

-- ============================================================
-- ٨. courier_wallet: نفس الدالة، وبزيادة الأرقام الجديدة
-- ============================================================

create or replace function public.courier_wallet()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_zone public.zones;
    v_fig  jsonb;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select z.* into v_zone
      from public.orders o join public.zones z on z.id = o.zone_id
     where o.courier_id = auth.uid()
     order by o.placed_at desc
     limit 1;
    if not found then
        select z.* into v_zone
          from public.zones z
         where z.is_active
         order by (select count(*) from public.shops s where s.zone_id = z.id) desc,
                  z.created_at
         limit 1;
    end if;

    v_fig := public._courier_fee_figures(auth.uid());

    return jsonb_build_object(
        'is_available', (select coalesce(is_available, false) from public.couriers
                          where profile_id = auth.uid()),
        'is_suspended', (select coalesce(is_suspended, false) from public.couriers
                          where profile_id = auth.uid()),
        'suspended_reason', (select suspended_reason from public.couriers
                              where profile_id = auth.uid()),
        'deliveries_total', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'),
        'deliveries_today', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'
                                and delivered_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo'),
        -- اللي ليه عند المنصة: أجور الرحلات + أي فلوس دفعها من جيبه في أوردر
        -- المنصة لغته (platform_borne)، لحد ما التسوية تصرفها.
        'earning_open_cents', public._courier_earnings_open_cents(auth.uid()),
        'earning_settled_cents', public._courier_earnings_settled_cents(auth.uid()),
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()),
        'cash_limit_cents', coalesce(v_zone.courier_cash_limit_cents, 0),
        'capacity_stops', public.courier_capacity_stops(auth.uid()),
        'active_stops', public.courier_active_stops(auth.uid()),
        -- محفظة المصاريف: مش كاش، ورصيد عند المنصة. البوابة مقفولة = أصفار.
        'wallet_active', public.wallet_is_open(),
        'wallet_starts_on', (select wallet_starts_on from public.app_settings where id),
        'fees_accrued_cents',  (v_fig ->> 'fees_accrued_cents')::integer,
        'fees_paid_cents',     (v_fig ->> 'fees_paid_cents')::integer,
        'gifts_cents',         (v_fig ->> 'gifts_cents')::integer,
        'order_credit_cents',  (v_fig ->> 'order_credit_cents')::integer,
        'remaining_due_cents', (v_fig ->> 'remaining_due_cents')::integer,
        'credit_left_cents',   (v_fig ->> 'credit_left_cents')::integer,
        'fee_blocked',         (select coalesce(fee_blocked, false) from public.couriers where profile_id = auth.uid()),
        'fee_stop_cents',      (select courier_fee_stop_cents from public.app_settings where id),
        'fee_resume_cents',    (select courier_fee_resume_cents from public.app_settings where id),
        'commission_bps_now',  public.commission_bps_now());
end $function$;

-- ============================================================
-- ٩. courier_day: نفس اليوم، وبزيادة مصاريف كل مشوار وصافيه
-- ============================================================

create or replace function public.courier_day()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
    v_trips jsonb;
    v_cancelled jsonb;
    v_count integer;
    v_earn  integer;
    v_unrec integer;
    v_unrec_sum integer;
    v_fee   integer;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select coalesce(jsonb_agg(row_to_json(t) order by t.delivered_at), '[]'::jsonb) into v_trips
      from (
        select o.id as order_id,
               o.code,
               o.delivered_at,
               o.kind,
               -- الأجرة بتتقرا من الدفتر زي الإجمالي بالظبط، ولو مفيش سطر
               -- مسجل بترجع لرسم التوصيل بتاع الأوردر عشان خانة «لسه ما اتسجلش».
               coalesce((select l.amount_cents from public.cash_ledger l
                          where l.order_id = o.id and l.kind = 'courier_delivery_earning'
                          limit 1), o.delivery_fee_cents) as fee_cents,
               exists (select 1 from public.cash_ledger l
                        where l.order_id = o.id and l.kind = 'courier_delivery_earning') as fee_recorded,
               exists (select 1 from public.cash_ledger l
                        where l.order_id = o.id and l.kind = 'courier_collected_delivery') as fee_collected,
               (select count(*) from public.order_shops os
                 where os.order_id = o.id and os.status not in ('dropped', 'rejected')) as stops,
               -- مصاريف الخدمة على المشوار ده، ورصيد الخصم اللي وصل منه، وصافيه.
               -- كله مقروء من سطر المحفظة، مش محسوب تاني هنا.
               coalesce((select w.amount_cents from public.wallet_entries w
                          where w.kind = 'service_fee' and w.order_id = o.id
                          limit 1), 0) as service_fee_cents,
               coalesce((select w.amount_cents from public.wallet_entries w
                          where w.kind = 'credit' and w.order_id = o.id
                          limit 1), 0) as credit_cents,
               coalesce((select l.amount_cents from public.cash_ledger l
                          where l.order_id = o.id and l.kind = 'courier_delivery_earning'
                          limit 1), 0)
                 - coalesce((select w.amount_cents from public.wallet_entries w
                              where w.kind = 'service_fee' and w.order_id = o.id
                              limit 1), 0) as net_cents
          from public.orders o
         where o.courier_id = auth.uid()
           and o.status = 'delivered'
           and o.delivered_at >= v_start
      ) t;

    -- الملغي وهو ماسكه: last_courier_id بيفضل بعد الإلغاء (0142)، فالسجل بيلاقيه
    -- حتى لو التليفون كان مقفول وقت الإلغاء.
    select coalesce(jsonb_agg(row_to_json(c) order by c.closed_at), '[]'::jsonb) into v_cancelled
      from (
        select o.id as order_id,
               o.code,
               o.status,
               o.cancel_reason,
               coalesce(o.closed_at, o.updated_at) as closed_at,
               coalesce((select l.amount_cents from public.cash_ledger l
                          where l.order_id = o.id and l.kind = 'courier_delivery_earning'
                          limit 1), 0) as fee_cents,
               exists (select 1 from public.cash_ledger l
                        where l.order_id = o.id and l.kind = 'courier_delivery_earning') as fee_recorded,
               (select count(*) from public.order_shops os
                 where os.order_id = o.id and os.picked_up_at is not null) as picked_stops
          from public.orders o
         where o.last_courier_id = auth.uid()
           and o.status in ('cancelled', 'failed')
           and coalesce(o.closed_at, o.updated_at) >= v_start
      ) c;

    select count(*),
           public._delivered_earnings_cents(auth.uid(), v_start),
           count(*) filter (where not (x ->> 'fee_recorded')::boolean),
           coalesce(sum((x ->> 'fee_cents')::integer) filter (where not (x ->> 'fee_recorded')::boolean), 0),
           coalesce(sum((x ->> 'service_fee_cents')::integer), 0)
      into v_count, v_earn, v_unrec, v_unrec_sum, v_fee
      from jsonb_array_elements(v_trips) x;

    return jsonb_build_object(
        'day_start', v_start,
        'wallet_active', public.wallet_is_open(),
        'trips', v_trips,
        'cancelled_trips', v_cancelled,
        'trips_count', v_count,
        'earning_cents', v_earn,
        'service_fee_cents', v_fee,
        'net_cents', v_earn - v_fee,
        'unrecorded_count', v_unrec,
        'unrecorded_cents', v_unrec_sum,
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()));
end $function$;

-- ============================================================
-- ١٠. سطور محفظته: «ليه عليّا ٩٥؟» بتتجاوب بتلات سطور مش برقم محفوظ
-- ============================================================

create or replace function public.courier_wallet_entries(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    return coalesce((
        select jsonb_agg(row_to_json(t) order by t.created_at desc)
          from (
            select e.id, e.kind, e.amount_cents, e.direction, e.rate_bps, e.order_id, e.note, e.created_at,
                   o.code as order_code
              from public.wallet_entries e
              left join public.orders o on o.id = e.order_id
             where e.wallet = 'courier' and e.courier_id = auth.uid()
             order by e.created_at desc
             limit greatest(1, least(coalesce(p_limit, 50), 200))
          ) t
    ), '[]'::jsonb);
end $function$;

-- ============================================================
-- ١١. الأوبس: يشوف المستحق ويسجل اللي اتحصّل فعلاً
-- ============================================================

create or replace function public.ops_courier_fee_figures(p_courier_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    return public._courier_fee_figures(p_courier_id);
end $function$;

-- التسجيل بيسجل اللي اتحصّل بالحرف، مش اللي المفروض. لو حصّل ٤٠ من ٤٥، السطر
-- ٤٠ والباقي ٥ يفضل ظاهر إنه عليه.
create or replace function public.ops_record_courier_fee_payment(
    p_courier_id uuid,
    p_amount_cents integer,
    p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_fig jsonb;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    if not public.wallet_is_open() then raise exception 'WALLET_NOT_ACTIVE'; end if;
    if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'BAD_AMOUNT'; end if;

    v_fig := public._courier_fee_figures(p_courier_id);
    if p_amount_cents > (v_fig ->> 'remaining_due_cents')::integer then
        raise exception 'MORE_THAN_DUE';
    end if;

    insert into public.wallet_entries
        (wallet, courier_id, kind, amount_cents, direction, note, created_by)
    values ('courier', p_courier_id, 'fee_payment', p_amount_cents, 1,
            coalesce(p_note, 'تحصيل مصاريف الخدمة'), auth.uid());

    return public._courier_fee_figures(p_courier_id);
end $function$;

-- العروض بتتجهز والبوابة مقفولة (ده تحضير)، لكن مفيش هدية بتنزل غير والبوابة مفتوحة.
create or replace function public.ops_wallet_promos()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(jsonb_agg(row_to_json(p) order by p.created_at desc), '[]'::jsonb)
      from public.wallet_promos p
     where public.my_role() = 'ops'
$function$;

create or replace function public.ops_set_wallet_promo(
    p_id uuid,
    p_title text,
    p_threshold_trips integer,
    p_amount_cents integer,
    p_starts_at timestamptz default null,
    p_ends_at timestamptz default null,
    p_is_active boolean default false)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_id uuid;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    if p_threshold_trips is null or p_threshold_trips < 1 then raise exception 'BAD_THRESHOLD'; end if;
    if p_amount_cents is null or p_amount_cents < 1 then raise exception 'BAD_AMOUNT'; end if;

    if p_id is null then
        insert into public.wallet_promos (title, threshold_trips, amount_cents, starts_at, ends_at, is_active)
        values (p_title, p_threshold_trips, p_amount_cents, p_starts_at, p_ends_at, p_is_active)
        returning id into v_id;
    else
        update public.wallet_promos
           set title = p_title,
               threshold_trips = p_threshold_trips,
               amount_cents = p_amount_cents,
               starts_at = p_starts_at,
               ends_at = p_ends_at,
               is_active = p_is_active
         where id = p_id
        returning id into v_id;
    end if;

    return v_id;
end $function$;

-- ============================================================
-- ١٢. الصلاحيات
-- ============================================================

revoke all on function public.wallet_is_open() from public, anon;
grant execute on function public.wallet_is_open() to authenticated;

revoke all on function public.wallet_state() from public, anon;
grant execute on function public.wallet_state() to authenticated;

revoke all on function public.commission_bps_now() from public, anon;
grant execute on function public.commission_bps_now() to authenticated;

revoke all on function public._wallet_kind_total_cents(text, uuid, text) from public, anon;
revoke all on function public._wallet_net_cents(text, uuid, text) from public, anon;
revoke all on function public._wallet_award_promos(uuid) from public, anon;
revoke all on function public._courier_fee_figures(uuid) from public, anon;
revoke all on function public._courier_fee_apply_block(uuid) from public, anon;

revoke all on function public.courier_fee_state() from public, anon;
grant execute on function public.courier_fee_state() to authenticated;

revoke all on function public.courier_wallet_entries(integer) from public, anon;
grant execute on function public.courier_wallet_entries(integer) to authenticated;

revoke all on function public.ops_courier_fee_figures(uuid) from public, anon;
grant execute on function public.ops_courier_fee_figures(uuid) to authenticated;

revoke all on function public.ops_record_courier_fee_payment(uuid, integer, text) from public, anon;
grant execute on function public.ops_record_courier_fee_payment(uuid, integer, text) to authenticated;

revoke all on function public.ops_wallet_promos() from public, anon;
grant execute on function public.ops_wallet_promos() to authenticated;

revoke all on function public.ops_set_wallet_promo(uuid, text, integer, integer, timestamptz, timestamptz, boolean) from public, anon;
grant execute on function public.ops_set_wallet_promo(uuid, text, integer, integer, timestamptz, timestamptz, boolean) to authenticated;

notify pgrst, 'reload schema';
