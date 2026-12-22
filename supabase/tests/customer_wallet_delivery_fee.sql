-- فحص محفظة العميل (migration 0409) — على الداتابيز بس، جوه معاملة واحدة وبترجع
-- (rollback) في الآخر، فمستحيل تسيب صف وراها.
--
-- اللي بيتأكد منه:
--   * الاختيار مش بيحرّك فلوس (الحركة في لحظة التحصيل بس).
--   * المغطى = الأقل بين الرصيد وأجرة التوصيل، والباقي كاش.
--   * الخصم من العميل والرصيد للمندوب بنفس المبلغ، والصفوف بتتكتب مرة واحدة.
--   * نداء التحصيل مرتين ما بيكتبش سطر تاني.
--   * مسار الكاش بيرفض بعد ما المحفظة دفعت (مفيش دفع مرتين).
--   * التسليم بيمشي عادي والأجر بيتقفل.
--   * الأوردر لو اتقفل بعد الدفع، الفلوس بترجع للعميل مرة واحدة.
--
-- الأرقام كلها بالقروش. الحساب كله هنا في الداتابيز زي التطبيق بالظبط.

begin;

create temp table reg_results (
    n serial,
    kind text,
    step text,
    ok boolean,
    detail text
) on commit drop;

create temp table reg_ctx (name text primary key, id uuid) on commit drop;

-- الفحص بيدخل ويخرج من الأدوار (set local role authenticated)، فلازم الجداول
-- المؤقتة تفضل مقروءة جوه الدور ده.
grant select on reg_ctx to authenticated;
grant select, insert on reg_results to authenticated;

create function pg_temp.put(p_name text, p_id uuid) returns void language sql as $fn$
    insert into reg_ctx (name, id) values (p_name, p_id)
    on conflict (name) do update set id = excluded.id;
$fn$;

create function pg_temp.get(p_name text) returns uuid language sql as $fn$
    select id from reg_ctx where name = p_name;
$fn$;

create function pg_temp.rec(p_kind text, p_step text, p_ok boolean, p_detail text default '')
returns void language sql as $fn$
    insert into reg_results (kind, step, ok, detail)
    values (p_kind, p_step, coalesce(p_ok, false), coalesce(p_detail, ''));
$fn$;

-- ── الأجهزة: عميل تجريبي حقيقي، مندوب تجريبي حقيقي، محل تجريبي مفتوح ─────────
-- عميل: أحمد سيد (is_test) · مندوب: مندوب اختبار QA (is_test) · محل: مطبخ بيتي للعرض
do $$
begin
    perform pg_temp.put('customer', '66c0b8a3-3b77-4b40-9b27-a5d9d2fe49e0');
    perform pg_temp.put('courier',  'edafbb98-da28-4dd1-be74-fe93b1fe5867');
    perform pg_temp.put('shop',     'ca7b666f-fe3a-4563-b9fc-2bbc907cba2a');
    perform pg_temp.put('product',  '2be50075-4046-4b22-b63f-c77ba200c11a');
end $$;

-- من هنا البوابة مفتوحة (وبترجع مقفولة مع الـrollback)
update public.app_settings set wallet_starts_on = current_date;

-- ── ٢) أوردر حقيقي من العميل التجريبي ──────────────────────────────────────
do $$
declare
    v_shop uuid := pg_temp.get('shop');
    v_lat double precision;
    v_lng double precision;
    v_order public.orders;
begin
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('customer'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_order := public.place_order(
        array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', pg_temp.get('product'), 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'wallet-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';

    perform pg_temp.put('order1', v_order.id);
    perform pg_temp.rec('new', 'a real order is placed with a delivery fee',
        v_order.id is not null and v_order.delivery_fee_cents > 0,
        format('%s fee=%s', v_order.code, v_order.delivery_fee_cents));
exception when others then
    perform pg_temp.rec('new', 'a real order is placed with a delivery fee', false, sqlerrm);
end $$;

-- ── ٣) البوابة مقفولة: مفيش اختيار قبل ما المحفظة تفتح ──────────────────────
do $$
declare v_err text;
begin
    update public.app_settings set wallet_starts_on = current_date + 30;
    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('customer'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.customer_set_wallet_cover(pg_temp.get('order1'), true);
        v_err := null;
    exception when others then v_err := sqlerrm;
    end;
    execute 'reset role';
    update public.app_settings set wallet_starts_on = current_date;
    perform pg_temp.rec('new', 'wallet closed: choosing wallet cover is refused',
        v_err = 'WALLET_NOT_ACTIVE', coalesce(v_err, 'no error'));
end $$;

-- ── ٤) صفر رصيد: الاختيار بيترفض، والحالة بتقول الأرقام ────────────────────
do $$
declare v_state jsonb; v_err text;
begin
    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('customer'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_state := public.order_wallet_cover_state(pg_temp.get('order1'));
    begin
        perform public.customer_set_wallet_cover(pg_temp.get('order1'), true);
        v_err := null;
    exception when others then v_err := sqlerrm;
    end;
    execute 'reset role';

    perform pg_temp.rec('new', 'state before choosing: not chosen, whole fee is cash',
        (v_state ->> 'chosen')::boolean = false
        and (v_state ->> 'covered_cents')::integer = 0
        and (v_state ->> 'cash_due_cents')::integer = (v_state ->> 'delivery_fee_cents')::integer,
        v_state::text);
    perform pg_temp.rec('new', 'zero balance: choosing wallet cover is refused',
        v_err = 'NO_WALLET_BALANCE', coalesce(v_err, 'no error'));
end $$;

-- ── ٥) رصيد في المحفظة، وبعدها الاختيار ────────────────────────────────────
do $$
declare v_state jsonb; v_before integer; v_after integer;
begin
    insert into public.wallet_entries (wallet, customer_id, kind, amount_cents, direction, note)
    values ('customer', pg_temp.get('customer'), 'credit', 5000, 1, 'رصيد تجربة الفحص (بيترجع)');

    v_before := public._customer_wallet_balance_cents(pg_temp.get('customer'));

    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('customer'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_state := public.customer_set_wallet_cover(pg_temp.get('order1'), true);
    execute 'reset role';

    v_after := public._customer_wallet_balance_cents(pg_temp.get('customer'));

    perform pg_temp.rec('new', 'choosing wallet cover moves no money',
        v_before = v_after and v_before = 5000, format('before=%s after=%s', v_before, v_after));
    perform pg_temp.rec('new', 'state after choosing: covered = fee, cash due = 0',
        (v_state ->> 'chosen')::boolean = true
        and (v_state ->> 'covered_cents')::integer = (v_state ->> 'delivery_fee_cents')::integer
        and (v_state ->> 'cash_due_cents')::integer = 0,
        v_state::text);
end $$;

-- ── ٦) المندوب بيحصّل: الخصم والرصيد في نفس اللحظة ─────────────────────────
do $$
declare
    v_res jsonb;
    v_fee integer;
    v_cust integer;
    v_credit integer;
    v_cash_rows integer;
    v_earning integer;
begin
    -- المحل قبل والمندوب خد الأوردر (تجهيز الفحص، مش جزء من الميزة)
    update public.orders set status = 'picking_up', courier_id = pg_temp.get('courier')
     where id = pg_temp.get('order1');

    select delivery_fee_cents into v_fee from public.orders where id = pg_temp.get('order1');

    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('courier'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_res := public.courier_collect_delivery_fee_wallet(pg_temp.get('order1'));
    execute 'reset role';

    v_cust := public._customer_wallet_balance_cents(pg_temp.get('customer'));

    select coalesce(sum(amount_cents), 0)::integer into v_credit
      from public.wallet_entries
     where wallet = 'courier' and courier_id = pg_temp.get('courier')
       and kind = 'credit' and direction = 1 and order_id = pg_temp.get('order1');

    select count(*) into v_cash_rows
      from public.cash_ledger
     where order_id = pg_temp.get('order1') and kind = 'courier_collected_delivery';

    select coalesce(sum(amount_cents), 0)::integer into v_earning
      from public.cash_ledger
     where order_id = pg_temp.get('order1') and kind = 'courier_delivery_earning';

    perform pg_temp.rec('new', 'collecting from wallet: covered = fee, nothing in cash',
        (v_res ->> 'from_wallet_cents')::integer = v_fee
        and (v_res ->> 'cash_cents')::integer = 0,
        v_res::text);
    perform pg_temp.rec('new', 'customer balance drops by exactly the fee',
        v_cust = 5000 - v_fee, format('fee=%s balance=%s', v_fee, v_cust));
    perform pg_temp.rec('new', 'courier wallet gets the same amount as credit',
        v_credit = v_fee, format('credit=%s fee=%s', v_credit, v_fee));
    perform pg_temp.rec('new', 'no cash row: the customer paid nothing in cash',
        v_cash_rows = 0, v_cash_rows::text);
    perform pg_temp.rec('new', 'the delivery earning row is still recorded open',
        v_earning = v_fee, format('earning=%s fee=%s', v_earning, v_fee));
end $$;

-- ── ٧) نداء تاني: نفس الأرقام، مفيش سطر جديد ───────────────────────────────
do $$
declare v_res jsonb; v_rows integer; v_before integer; v_kinds text;
begin
    select count(*), string_agg(kind || ':' || wallet || ':' || direction, ', ' order by kind)
      into v_before, v_kinds
      from public.wallet_entries
     where order_id = pg_temp.get('order1');

    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('courier'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_res := public.courier_collect_delivery_fee_wallet(pg_temp.get('order1'));
    execute 'reset role';

    select count(*) into v_rows from public.wallet_entries
     where order_id = pg_temp.get('order1');

    perform pg_temp.rec('new', 'calling collect twice writes no second row',
        v_rows = v_before
        and (select count(*) from public.wallet_entries
              where order_id = pg_temp.get('order1')
                and wallet = 'customer' and kind = 'credit' and direction = -1) = 1
        and (select count(*) from public.wallet_entries
              where order_id = pg_temp.get('order1')
                and wallet = 'courier' and kind = 'credit' and direction = 1) = 1,
        format('before=%s after=%s rows=[%s]', v_before, v_rows, v_kinds));
    perform pg_temp.rec('new', 'calling collect twice returns the same numbers',
        (v_res ->> 'already')::boolean = true
        and (v_res ->> 'from_wallet_cents')::integer
            = (select delivery_fee_cents from public.orders where id = pg_temp.get('order1')),
        v_res::text);
end $$;

-- ── ٨) مسار الكاش بيرفض بعد ما المحفظة دفعت ────────────────────────────────
do $$
declare v_err text;
begin
    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('courier'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.courier_collect_delivery_fee(pg_temp.get('order1'));
        v_err := null;
    exception when others then v_err := sqlerrm;
    end;
    execute 'reset role';

    perform pg_temp.rec('new', 'cash collection is refused after the wallet paid',
        v_err = 'DELIVERY_FEE_FROM_WALLET', coalesce(v_err, 'no error'));
end $$;

-- ── ٩) التسليم بيمشي عادي، والأجر بيتقفل ───────────────────────────────────
do $$
declare v_err text; v_status text; v_open integer; v_code text;
begin
    update public.order_shops
       set status = 'ready', payment_status = 'cash_collected', picked_up_at = now()
     where order_id = pg_temp.get('order1');
    update public.orders set status = 'delivering' where id = pg_temp.get('order1');

    -- الكود بيتقري قبل تغيير الدور: RLS على order_codes بتخلي القراءة جوه الدور فاضية
    select code into v_code from public.order_codes where order_id = pg_temp.get('order1');

    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('courier'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.order_transition(
            pg_temp.get('order1'), 'delivered', null, v_code, null);
        v_err := null;
    exception when others then v_err := sqlerrm;
    end;
    execute 'reset role';

    select status into v_status from public.orders where id = pg_temp.get('order1');
    select count(*) into v_open from public.cash_ledger
     where order_id = pg_temp.get('order1')
       and kind = 'courier_delivery_earning' and status = 'open';

    perform pg_temp.rec('new', 'a wallet-paid order still delivers normally',
        v_err is null and v_status = 'delivered', coalesce(v_err, coalesce(v_status, '?')));
    perform pg_temp.rec('new', 'the delivery earning closes at delivery',
        v_open = 0, v_open::text);
end $$;

-- ── ١٠) رصيد أقل من الأجرة: المغطى جزء والباقي كاش ─────────────────────────
do $$
declare
    v_shop uuid := pg_temp.get('shop');
    v_lat double precision;
    v_lng double precision;
    v_order public.orders;
    v_res jsonb;
    v_fee integer;
    v_cash integer;
    v_cust integer;
begin
    -- نصّفر رصيد العميل ونحط ٧٠٠ قرش بس
    insert into public.wallet_entries (wallet, customer_id, kind, amount_cents, direction, note)
    select 'customer', pg_temp.get('customer'), 'credit',
           public._customer_wallet_balance_cents(pg_temp.get('customer')), -1, 'تصفير تجربة الفحص'
     where public._customer_wallet_balance_cents(pg_temp.get('customer')) > 0;

    insert into public.wallet_entries (wallet, customer_id, kind, amount_cents, direction, note)
    values ('customer', pg_temp.get('customer'), 'credit', 700, 1, 'رصيد تجربة الفحص (بيترجع)');

    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;
    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('customer'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_order := public.place_order(
        array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', pg_temp.get('product'), 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'wallet-' || replace(gen_random_uuid()::text, '-', ''));
    perform public.customer_set_wallet_cover(v_order.id, true);
    execute 'reset role';

    perform pg_temp.put('order2', v_order.id);
    v_fee := v_order.delivery_fee_cents;

    update public.orders set status = 'picking_up', courier_id = pg_temp.get('courier')
     where id = v_order.id;

    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('courier'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_res := public.courier_collect_delivery_fee_wallet(v_order.id);
    execute 'reset role';

    select coalesce(sum(amount_cents), 0)::integer into v_cash
      from public.cash_ledger
     where order_id = v_order.id and kind = 'courier_collected_delivery';
    v_cust := public._customer_wallet_balance_cents(pg_temp.get('customer'));

    perform pg_temp.rec('new', 'balance below the fee: wallet covers what it has, rest is cash',
        (v_res ->> 'from_wallet_cents')::integer = 700
        and (v_res ->> 'cash_cents')::integer = v_fee - 700
        and v_cash = v_fee - 700
        and v_cust = 0,
        format('fee=%s res=%s cash_row=%s balance=%s', v_fee, v_res::text, v_cash, v_cust));
end $$;

-- ── ١١) الأوردر اتقفل بعد الدفع: الفلوس بترجع للعميل مرة واحدة ─────────────
do $$
declare v_paid integer; v_refund integer; v_after integer;
begin
    select coalesce(sum(amount_cents), 0)::integer into v_paid
      from public.wallet_entries
     where wallet = 'customer' and customer_id = pg_temp.get('customer')
       and kind = 'credit' and direction = -1 and order_id = pg_temp.get('order2');

    -- إغلاق من الأوبس (المندوب حصّل وبعدين الأوردر فشل)
    update public.orders set status = 'failed' where id = pg_temp.get('order2');

    select coalesce(sum(amount_cents), 0)::integer into v_refund
      from public.wallet_entries
     where wallet = 'customer' and customer_id = pg_temp.get('customer')
       and kind = 'credit' and direction = 1 and order_id = pg_temp.get('order2');

    -- نداء تاني للإغلاق ما يستردش تاني
    update public.orders set status = 'cancelled' where id = pg_temp.get('order2');
    select coalesce(sum(amount_cents), 0)::integer into v_after
      from public.wallet_entries
     where wallet = 'customer' and customer_id = pg_temp.get('customer')
       and kind = 'credit' and direction = 1 and order_id = pg_temp.get('order2');

    perform pg_temp.rec('new', 'closing a wallet-paid order refunds the customer exactly once',
        v_paid > 0 and v_refund = v_paid and v_after = v_paid,
        format('paid=%s refund=%s after_second_close=%s', v_paid, v_refund, v_after));
end $$;

-- ── ١٢) الأرقام اللي الشاشة بتعرضها من السيرفر بس ──────────────────────────
do $$
declare v_state jsonb;
begin
    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('customer'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_state := public.order_wallet_cover_state(pg_temp.get('order2'));
    execute 'reset role';

    perform pg_temp.rec('new', 'state reports paid fee and zero cash due after the wallet paid',
        (v_state ->> 'paid_from_wallet_cents')::integer = 700
        and (v_state ->> 'cash_due_cents')::integer = 0
        and (v_state ->> 'paid')::boolean = true,
        v_state::text);
end $$;

-- ── ١٣) RLS: عميل تاني ما يشوفش اختيار عميل ────────────────────────────────
do $$
declare v_seen integer;
begin
    perform set_config('request.jwt.claims',
        json_build_object('sub', 'b7e44685-8a44-48b5-8f4a-24aa166480c3', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into v_seen from public.order_wallet_cover
     where order_id = pg_temp.get('order1');
    execute 'reset role';

    perform pg_temp.rec('new', 'another customer cannot read the cover row',
        v_seen = 0, v_seen::text);
end $$;

-- ── ١٤) دالة الرصيد الداخلية مش متاحة للتطبيق ─────────────────────────────
do $$
declare v_err text;
begin
    perform set_config('request.jwt.claims',
        json_build_object('sub', pg_temp.get('customer'), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public._customer_wallet_balance_cents('b7e44685-8a44-48b5-8f4a-24aa166480c3');
        v_err := null;
    exception when others then v_err := sqlerrm;
    end;
    execute 'reset role';

    perform pg_temp.rec('new', 'a customer cannot read another customer balance',
        v_err like 'permission denied%', coalesce(v_err, 'no error'));
end $$;

-- ── التقرير ────────────────────────────────────────────────────────────────
select json_build_object(
    'total', count(*),
    'passed', count(*) filter (where ok),
    'failed', count(*) filter (where not ok),
    'new_failed', count(*) filter (where not ok and kind = 'new'),
    'checks', json_agg(json_build_object('n', n, 'kind', kind, 'step', step, 'ok', ok, 'detail', detail) order by n)
)::text as report
  from reg_results;

rollback;
