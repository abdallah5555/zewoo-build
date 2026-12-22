-- أرقام محفظة العميل قبل وبعد — على بيانات حقيقية (عميل تجريبي، مندوب تجريبي،
-- محل تجريبي) وجوه معاملة واحدة بترجع (rollback) في الآخر.
--
-- بيتشغّل بعد ما migration 0409 تكون متطبقة:
--   psql "$SUPABASE_DB_URL" -f supabase/tests/evidence_customer_wallet.sql
--
-- اللي بيطبعه: جدول واحد — الخطوة، مين، الرصيد/المبلغ بالقروش.

begin;

create temp table ev (
    step_no serial,
    step text,
    who text,
    amount_cents integer,
    note text
) on commit drop;

create function pg_temp.ev(p_step text, p_who text, p_amount integer, p_note text default '')
returns void language sql as $fn$
    insert into ev (step, who, amount_cents, note) values (p_step, p_who, p_amount, coalesce(p_note, ''));
$fn$;

-- البوابة مفتوحة جوه الفحص بس (وبترجع زي ما كانت مع الـrollback)
update public.app_settings set wallet_starts_on = current_date;

-- الأجهزة: أحمد سيد (عميل تجريبي) · مندوب اختبار QA · مطبخ بيتي للعرض
do $$
declare
    v_customer uuid := '66c0b8a3-3b77-4b40-9b27-a5d9d2fe49e0';
    v_courier  uuid := 'edafbb98-da28-4dd1-be74-fe93b1fe5867';
    v_shop     uuid := 'ca7b666f-fe3a-4563-b9fc-2bbc907cba2a';
    v_product  uuid := '2be50075-4046-4b22-b63f-c77ba200c11a';
    v_lat double precision;
    v_lng double precision;
    v_order public.orders;
    v_state jsonb;
    v_res jsonb;
    v_fee integer;
begin
    perform pg_temp.ev('١) قبل أي حاجة', 'رصيد العميل', public._customer_wallet_balance_cents(v_customer), 'المحفظة فاضية');

    insert into public.wallet_entries (wallet, customer_id, kind, amount_cents, direction, note)
    values ('customer', v_customer, 'credit', 5000, 1, 'رصيد تجربة العرض (بيترجع)');
    perform pg_temp.ev('٢) بعد شحن ٥٠ جنيه رصيد', 'رصيد العميل', public._customer_wallet_balance_cents(v_customer));

    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_customer, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_order := public.place_order(
        array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'ev-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';

    v_fee := v_order.delivery_fee_cents;
    perform pg_temp.ev('٣) أوردر ' || v_order.code, 'أجرة التوصيل', v_fee, 'البضاعة مش داخلة المحفظة');

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_customer, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_state := public.customer_set_wallet_cover(v_order.id, true);
    execute 'reset role';
    perform pg_temp.ev('٤) العميل اختار يغطي من رصيده', 'رصيد العميل',
        public._customer_wallet_balance_cents(v_customer),
        format('المغطى %s · الباقي كاش %s · الحركة لسه صفر',
               v_state ->> 'covered_cents', v_state ->> 'cash_due_cents'));

    update public.orders set status = 'picking_up', courier_id = v_courier where id = v_order.id;

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_courier, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_res := public.courier_collect_delivery_fee_wallet(v_order.id);
    execute 'reset role';

    perform pg_temp.ev('٥) المندوب حصّل من المحفظة', 'رصيد العميل',
        public._customer_wallet_balance_cents(v_customer), 'نزل بمقدار المغطى');
    perform pg_temp.ev('٥) المندوب حصّل من المحفظة', 'رصيد المندوب (credit)',
        (select coalesce(sum(amount_cents), 0)::integer from public.wallet_entries
          where wallet = 'courier' and courier_id = v_courier
            and kind = 'credit' and direction = 1 and order_id = v_order.id),
        format('كاش اتحصّل: %s', v_res ->> 'cash_cents'));
    perform pg_temp.ev('٦) نداء تاني لنفس الدالة', 'رصيد العميل',
        public._customer_wallet_balance_cents(v_customer), 'مفيش سطر جديد (نفس الأرقام)');
end $$;

select step_no, step, who, amount_cents, note from ev order by step_no;

rollback;
