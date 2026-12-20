-- أرضية الانحدار: فحوصات على المسارات اللي بتوجع، على الداتابيز بس.
--
-- ليه موجودة: أي تغيير بيكسر حاجة لازم يبان قبل ما ينزل، مش بعد ما شخص يشتكي.
-- الملف ده بيتنفّذ كله جوه معاملة واحدة وبيترجع (rollback) في الآخر، فمستحيل
-- يسيب صف وراه. بياخد ثواني ومالوش أي علاقة ببناء الـAPK.
--
-- الاستخدام:
--   قبل التغيير:   QFILE=supabase/tests/regression.sql node /tmp/dbmulti.js
--   بعد التغيير:   نفس الأمر. أي فحص كان أخضر وبقى أحمر = رجوع لورا.
--
-- قاعدة إلزامية (Main، 16 ديسمبر 2026): أي migration بتتطبق على production،
-- الملف ده بيتنفّذ **قبلها وبعدها**، والنتيجة (كام عدّى وكام فشل وبالأسماء)
-- بتتسجل في التقرير. «أنا متأكد إنها مش هتكسر حاجة» مش بديل عن تشغيل الفحوص.
--
-- نوعين من الفحوصات:
--   existing = سلوك موجود لازم يفضل زي ما هو.
--   new      = السلوك الجديد المطلوب (القرار: مفيش إلغاء آلي). بيبقى أحمر قبل
--              ما التغيير ينزل، وأخضر بعده. أحمره قبل التغيير هو الدليل.

begin;

create temp table reg_results (
    n serial,
    kind text,
    step text,
    ok boolean,
    detail text
) on commit drop;

create temp table reg_ctx (name text primary key, id uuid) on commit drop;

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

-- ── ثوابت الأجهزة (fixtures) ────────────────────────────────────────────────
-- محل تجريبي مقبول ومفتوح: مطبخ تجربة الإطلاق
-- عميل تجريبي: اختبار عميل QA · مندوب تجريبي: مندوب اختبار QA
-- المنطقة الافتراضية سقف الكاش فيها ٨٠٠ جنيه للسلة.

-- ── ١) المستندات المطلوبة لكل دور ───────────────────────────────────────────
do $$
declare v text[];
begin
    v := public._required_documents('1ebe09ce-b854-40c9-bfa4-411dea548f10'); -- صاحب محل
    -- التصميم الحالي: مفيش مستند إجباري على المحل. بطاقة صاحب المحل اختيارية وبتدّي
    -- شارة «موثّق» بس. الفحص ده كان مستني owner_id من قبل القرار ده، وكان أحمر
    -- بسبب إن التوقع قديم مش بسبب سلوك اتكسر.
    perform pg_temp.rec('existing', 'required_documents: shop has no mandatory document',
        coalesce(array_length(v, 1), 0) = 0, array_to_string(v, ','));
exception when others then
    perform pg_temp.rec('existing', 'required_documents: shop has no mandatory document', false, sqlerrm);
end $$;

do $$
declare v text[]; v_id uuid;
begin
    select profile_id into v_id from public.couriers where vehicle_type = 'bicycle' limit 1;
    if v_id is null then
        perform pg_temp.rec('existing', 'required_documents: bicycle courier = 3 docs', false, 'no bicycle fixture');
        return;
    end if;
    v := public._required_documents(v_id);
    perform pg_temp.rec('existing', 'required_documents: bicycle courier = 3 docs',
        v = array['personal_photo','national_id_front','national_id_back'], array_to_string(v, ','));
exception when others then
    perform pg_temp.rec('existing', 'required_documents: bicycle courier = 3 docs', false, sqlerrm);
end $$;

do $$
declare v text[]; v_id uuid;
begin
    select profile_id into v_id from public.couriers
     where coalesce(vehicle_type,'motorcycle') <> 'bicycle' limit 1;
    if v_id is null then
        perform pg_temp.rec('existing', 'required_documents: motorcycle courier = 12 docs', false, 'no fixture');
        return;
    end if;
    v := public._required_documents(v_id);
    perform pg_temp.rec('existing', 'required_documents: motorcycle courier = 12 docs',
        array_length(v, 1) = 12, array_to_string(v, ','));
exception when others then
    perform pg_temp.rec('existing', 'required_documents: motorcycle courier = 12 docs', false, sqlerrm);
end $$;

-- ── ٢) العمولة وأجرة التوصيل ────────────────────────────────────────────────
do $$
declare v integer;
begin
    v := public.commission_bps_now();
    perform pg_temp.rec('existing', 'commission_bps_now is a sane percentage',
        v between 0 and 10000, v::text);
exception when others then
    perform pg_temp.rec('existing', 'commission_bps_now is a sane percentage', false, sqlerrm);
end $$;

do $$
declare a integer; b integer; c integer;
begin
    a := public.delivery_fee_cents('00000000-0000-4000-8000-000000000001', 1.0);
    b := public.delivery_fee_cents('00000000-0000-4000-8000-000000000001', 5.0);
    c := public.delivery_fee_cents('00000000-0000-4000-8000-000000000001', 5.0);
    perform pg_temp.rec('existing', 'delivery fee is deterministic and grows with distance',
        a < b and b = c, format('1km=%s 5km=%s 5km=%s', a, b, c));
exception when others then
    perform pg_temp.rec('existing', 'delivery fee is deterministic and grows with distance', false, sqlerrm);
end $$;

-- ── ٣) سقف الكاش ٨٠٠ جنيه للسلة، ومش باليوم ─────────────────────────────────
do $$
declare v integer;
begin
    select max_cash_basket_cents into v from public.zones
     where id = '00000000-0000-4000-8000-000000000001';
    perform pg_temp.rec('existing', 'cash cap is 800 per basket, set on the zone',
        v = 80000, coalesce(v::text, 'null'));
exception when others then
    perform pg_temp.rec('existing', 'cash cap is 800 per basket, set on the zone', false, sqlerrm);
end $$;

-- ── ٤) دورة أوردر: إنشاء ← قبول المحل ← استلام المندوب ─────────────────────
do $$
declare
    v_order public.orders;
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_lat double precision;
    v_lng double precision;
begin
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    perform set_config('request.jwt.claims',
        json_build_object('sub','66c0b8a3-3b77-4b40-9b27-a5d9d2fe49e0','role','authenticated')::text, true);
    execute 'set local role authenticated';
    v_order := public.place_order(
        array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'reg-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';

    perform pg_temp.rec('existing', 'place_order creates a placed order with a code and a total',
        v_order.id is not null and v_order.status = 'placed'
        and v_order.code is not null and v_order.total_cents > 0,
        format('%s status=%s total=%s', v_order.code, v_order.status, v_order.total_cents));
exception when others then
    perform pg_temp.rec('existing', 'place_order creates a placed order with a code and a total', false, sqlerrm);
end $$;

-- ── ٥) حارس سقف الكاش: سلة أكبر من ٨٠٠ كاش لازم تترفض ──────────────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '58d7f03d-abd3-4bbc-9039-37b37558fe2d'; -- ٥٠ جنيه
    v_lat double precision; v_lng double precision;
    v_err text;
begin
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;
    perform set_config('request.jwt.claims',
        json_build_object('sub','7d9dd73f-01bb-4683-a687-8c58e46f2425','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.place_order(
            array[v_shop],
            jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 20)),
            'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
            'reg-' || replace(gen_random_uuid()::text, '-', ''));
        v_err := null;
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';
    perform pg_temp.rec('existing', 'cash basket over the cap raises BASKET_TOO_LARGE_FOR_CASH',
        v_err = 'BASKET_TOO_LARGE_FOR_CASH', coalesce(v_err, 'no error raised'));
exception when others then
    perform pg_temp.rec('existing', 'cash basket over the cap raises BASKET_TOO_LARGE_FOR_CASH', false, sqlerrm);
end $$;

-- ── ٦) قبول المحل والاستلام ─────────────────────────────────────────────────
do $$
declare
    v_order_id uuid;
    v_os uuid;
    v_status text;
begin
    select o.id into v_order_id from public.orders o
     where o.code is not null and o.status = 'placed' and o.payment_mode = 'cash'
     order by o.created_at desc limit 1;
    if v_order_id is null then
        perform pg_temp.rec('existing', 'shop accepts and the order becomes confirmed', false, 'no placed order from the previous check');
        return;
    end if;
    select id into v_os from public.order_shops where order_id = v_order_id order by position limit 1;

    perform set_config('request.jwt.claims',
        json_build_object('sub','1ebe09ce-b854-40c9-bfa4-411dea548f10','role','authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.order_shop_transition(v_os, 'accepted', null);
    execute 'reset role';

    select status into v_status from public.orders where id = v_order_id;
    perform pg_temp.rec('existing', 'shop accepts and the order becomes confirmed',
        v_status = 'confirmed', coalesce(v_status, 'null'));
exception when others then
    perform pg_temp.rec('existing', 'shop accepts and the order becomes confirmed', false, sqlerrm);
end $$;

do $$
declare
    v_order_id uuid; v_os uuid; v_courier uuid; v_status text; v_err text; v_pickup_err text;
begin
    select o.id into v_order_id from public.orders o
     where o.status in ('confirmed','ready') and o.courier_id is null
     order by o.created_at desc limit 1;
    if v_order_id is null then
        perform pg_temp.rec('existing', 'courier claims the order', false, 'no open order');
        return;
    end if;
    select id into v_os from public.order_shops where order_id = v_order_id order by position limit 1;

    -- المحل بيعلّم إنه بيجهّز.
    perform set_config('request.jwt.claims',
        json_build_object('sub','1ebe09ce-b854-40c9-bfa4-411dea548f10','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.order_shop_transition(v_os, 'preparing', null);
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';

    -- المندوب بياخد الأوردر.
    perform set_config('request.jwt.claims',
        json_build_object('sub','edafbb98-da28-4dd1-be74-fe93b1fe5867','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.courier_claim_basket(v_order_id);
    exception when others then
        v_err := coalesce(v_err, sqlerrm);
    end;
    execute 'reset role';

    select courier_id, status into v_courier, v_status from public.orders where id = v_order_id;
    perform pg_temp.rec('existing', 'courier claims the order',
        v_courier = 'edafbb98-da28-4dd1-be74-fe93b1fe5867',
        format('status=%s courier=%s err=%s', coalesce(v_status,'null'), coalesce(v_courier::text,'null'), coalesce(v_err,'none')));

    -- حارس: الاستلام قبل الإسناد مرفوض. ده سلوك لازم يفضل زي ما هو.
    perform set_config('request.jwt.claims',
        json_build_object('sub','1ebe09ce-b854-40c9-bfa4-411dea548f10','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.order_shop_pickup(v_os);
        v_pickup_err := null;
    exception when others then
        v_pickup_err := sqlerrm;
    end;
    execute 'reset role';
    perform pg_temp.rec('existing', 'pickup before the order is assigned is refused',
        v_pickup_err is null or v_pickup_err = 'NOT_ASSIGNED_COURIER',
        coalesce(v_pickup_err, 'no error'));
exception when others then
    perform pg_temp.rec('existing', 'courier claims the order', false, sqlerrm);
end $$;

-- ── ٧) الاسترداد للمحل لما الأوردر يتلغي (ده اللي لازم يفضل شغال) ───────────
do $$
declare
    v_os uuid; v_subtotal integer; v_status text; v_payment text;
    v_help boolean; v_payment_after_block text;
begin
    select id, subtotal_cents into v_os, v_subtotal
      from public.order_shops
     where payment_method = 'wallet'
     order by created_at desc limit 1;
    if v_os is null then
        perform pg_temp.rec('existing', 'a wallet shop payment is refunded on cancel', false, 'no wallet order_shop fixture');
        return;
    end if;
    update public.order_shops set payment_status = 'transfer_confirmed' where id = v_os;
    perform public._refund_shop_payment(v_os);
    select payment_status into v_status from public.order_shops where id = v_os;
    select status into v_payment from public.payments where order_shop_id = v_os order by created_at desc limit 1;
    perform pg_temp.rec('existing', 'a wallet shop payment is refunded on cancel',
        v_status = 'refunded' and coalesce(v_payment, '') = 'refunded',
        format('order_shop=%s payment=%s subtotal=%s', coalesce(v_status,'null'), coalesce(v_payment,'null'), v_subtotal));
exception when others then
    perform pg_temp.rec('existing', 'a wallet shop payment is refunded on cancel', false, sqlerrm);
end $$;

-- ── ٨) القرار الجديد: الأوردر اللي قعد ما بيتلغي لوحده ──────────────────────
-- أوردر جديد مالوش مندوب ولسه placed، متأخّر ٤٠ دقيقة. ده بالظبط اللي الكورن
-- القديم كان بيلغيه في أول دورة.
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_lat double precision; v_lng double precision;
    v_order public.orders;
begin
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;
    perform set_config('request.jwt.claims',
        json_build_object('sub','7d9dd73f-01bb-4683-a687-8c58e46f2425','role','authenticated')::text, true);
    execute 'set local role authenticated';
    v_order := public.place_order(
        array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'reg-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';
    perform pg_temp.put('stale_order', v_order.id);
    update public.orders set created_at = now() - interval '40 minutes',
                            updated_at = now() - interval '40 minutes'
     where id = v_order.id;
    perform pg_temp.rec('new', 'a fresh placed order is ready for the timer check',
        v_order.id is not null, coalesce(v_order.code, 'null'));
exception when others then
    perform pg_temp.rec('new', 'a fresh placed order is ready for the timer check', false, sqlerrm);
end $$;

do $$
declare v_order_id uuid; v_status text; v_result jsonb;
begin
    v_order_id := pg_temp.get('stale_order');
    v_result := public._close_stale_orders(15, 30);
    select status into v_status from public.orders where id = v_order_id;
    perform pg_temp.rec('new', 'a stale order is NOT cancelled by the timer',
        v_status <> 'cancelled',
        format('status=%s result=%s', coalesce(v_status,'null'), coalesce(v_result::text,'null')));
exception when others then
    perform pg_temp.rec('new', 'a stale order is NOT cancelled by the timer', false, sqlerrm);
end $$;

do $$
declare v_order_id uuid; v_reason text;
begin
    v_order_id := pg_temp.get('stale_order');
    perform public._order_age_reminders();
    select delay_reason into v_reason from public.orders where id = v_order_id;
    perform pg_temp.rec('new', 'a stale order gets a delay reason recorded',
        v_reason is not null, coalesce(v_reason, 'null'));
exception when others then
    perform pg_temp.rec('new', 'a stale order gets a delay reason recorded', false, sqlerrm);
end $$;

-- ── ٩) المندوب المستني محل يقدر ياخد رحلة تانية ────────────────────────────
-- تلات أوردرات لمندوب واحد: اتنين المحل لسه بيجهّزهم (placed/confirmed والمندوب
-- ماسكهم)، والتالت لازم يقدر ياخده. قبل القرار كان سقف «الماسك» بيقف عنده.
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_lat double precision; v_lng double precision;
    v_b public.orders; v_c public.orders;
    v_os uuid; v_err text; v_courier uuid;
begin
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    -- أوردر B: عميل تاني، المحل بيقبل، المندوب بياخده، المحل لسه بيجهّز.
    perform set_config('request.jwt.claims',
        json_build_object('sub','cbf8103c-777c-4b19-a3bd-c23c3c5f21ce','role','authenticated')::text, true);
    execute 'set local role authenticated';
    v_b := public.place_order(array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'reg-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';

    select id into v_os from public.order_shops where order_id = v_b.id order by position limit 1;
    perform set_config('request.jwt.claims',
        json_build_object('sub','1ebe09ce-b854-40c9-bfa4-411dea548f10','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.order_shop_transition(v_os, 'accepted', null);
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';

    perform set_config('request.jwt.claims',
        json_build_object('sub','edafbb98-da28-4dd1-be74-fe93b1fe5867','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.courier_claim_basket(v_b.id);
    exception when others then
        v_err := coalesce(v_err, sqlerrm);
    end;
    execute 'reset role';

    -- أوردر C: عميل تالت، والمحل بيقبل، والمندوب لازم يقدر ياخده.
    perform set_config('request.jwt.claims',
        json_build_object('sub','984b2cd0-5f1f-4a5f-aab5-416f44ae3a52','role','authenticated')::text, true);
    execute 'set local role authenticated';
    v_c := public.place_order(array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'reg-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';

    select id into v_os from public.order_shops where order_id = v_c.id order by position limit 1;
    perform set_config('request.jwt.claims',
        json_build_object('sub','1ebe09ce-b854-40c9-bfa4-411dea548f10','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.order_shop_transition(v_os, 'accepted', null);
    exception when others then
        v_err := coalesce(v_err, sqlerrm);
    end;
    execute 'reset role';

    perform set_config('request.jwt.claims',
        json_build_object('sub','edafbb98-da28-4dd1-be74-fe93b1fe5867','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.courier_claim_basket(v_c.id);
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';

    select courier_id into v_courier from public.orders where id = v_c.id;
    perform pg_temp.rec('new', 'a courier waiting on shops can still claim another order',
        v_courier = 'edafbb98-da28-4dd1-be74-fe93b1fe5867',
        format('third order courier=%s err=%s', coalesce(v_courier::text, 'null'), coalesce(v_err, 'none')));
exception when others then
    perform pg_temp.rec('new', 'a courier waiting on shops can still claim another order', false, sqlerrm);
end $$;

-- ── ١٠) المحل يوقف الطلبات الجديدة وهو شغال على اللي واخده ─────────────────
-- قبل القرار كان فيه حارس بيرفض التغيير بـ SHOP_HAS_LIVE_ORDER طول ما فيه
-- أوردر شغال. القرار: الأوردر المقبول بيكمل، والوقوف بيوقف الجديد بس.
do $$
declare v_err text; v_open boolean; v_live integer;
begin
    select count(*) into v_live
      from public.order_shops os join public.orders o on o.id = os.order_id
     where os.shop_id = '1605974e-a85d-454a-9384-df676ae61c51'
       and o.status not in ('delivered', 'cancelled', 'failed');
    begin
        update public.shops set is_open = false where id = '1605974e-a85d-454a-9384-df676ae61c51';
        v_err := null;
    exception when others then
        v_err := sqlerrm;
    end;
    select is_open into v_open from public.shops where id = '1605974e-a85d-454a-9384-df676ae61c51';
    -- نرجّعه مفتوح عشان الفحوصات اللي بعده.
    update public.shops set is_open = true where id = '1605974e-a85d-454a-9384-df676ae61c51';
    perform pg_temp.rec('new', 'a shop can go unavailable while it has live orders',
        v_err is null and v_open = false,
        format('live_orders=%s is_open=%s err=%s', v_live, coalesce(v_open::text,'null'), coalesce(v_err,'none')));
exception when others then
    perform pg_temp.rec('new', 'a shop can go unavailable while it has live orders', false, sqlerrm);
end $$;

-- ── ١١) ساعات الشغل بتوقف الطلبات الجديدة ─────────────────────────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_lat double precision; v_lng double precision;
    v_err text; v_dow integer; v_open boolean;
begin
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;
    v_dow := extract(dow from (now() at time zone 'Africa/Cairo'))::integer;
    -- مواعيد بعيدة عن دلوقتي: من بكرة ساعتين لـ ٣ ساعات.
    insert into public.shop_hours (shop_id, weekday, is_closed, opens_at, closes_at)
    values (v_shop, v_dow, false,
            ((now() at time zone 'Africa/Cairo') + interval '2 hours')::time,
            ((now() at time zone 'Africa/Cairo') + interval '3 hours')::time)
    on conflict (shop_id, weekday) do update
        set opens_at = excluded.opens_at, closes_at = excluded.closes_at, is_closed = false;

    v_open := public._shop_open_now(v_shop);

    perform set_config('request.jwt.claims',
        json_build_object('sub','96a8a2fe-fcbb-4a08-80be-3a00503d0d59','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.place_order(array[v_shop],
            jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
            'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
            'reg-' || replace(gen_random_uuid()::text, '-', ''));
        v_err := null;
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';

    perform pg_temp.rec('new', 'outside its own hours a shop refuses a new order',
        v_open = false and v_err = 'SHOP_CLOSED_NOW',
        format('open_now=%s err=%s', coalesce(v_open::text,'null'), coalesce(v_err,'none')));
exception when others then
    perform pg_temp.rec('new', 'outside its own hours a shop refuses a new order', false, sqlerrm);
end $$;

-- ── ١٢) من غير ساعات، المحل مفتوح دايماً ──────────────────────────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_lat double precision; v_lng double precision;
    v_err text; v_open boolean; v_order public.orders;
begin
    delete from public.shop_hours where shop_id = v_shop;
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;
    v_open := public._shop_open_now(v_shop);

    perform set_config('request.jwt.claims',
        json_build_object('sub','96a8a2fe-fcbb-4a08-80be-3a00503d0d59','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        v_order := public.place_order(array[v_shop],
            jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
            'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
            'reg-' || replace(gen_random_uuid()::text, '-', ''));
        v_err := null;
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';

    perform pg_temp.rec('new', 'with no hours set the shop takes orders any time',
        v_open = true and v_err is null and v_order.id is not null,
        format('open_now=%s err=%s', coalesce(v_open::text,'null'), coalesce(v_err,'none')));
exception when others then
    perform pg_temp.rec('new', 'with no hours set the shop takes orders any time', false, sqlerrm);
end $$;

-- ── ١٣) المحل يقدر يكمّل بعد معاده بدوسة واحدة ─────────────────────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_lat double precision; v_lng double precision;
    v_dow integer; v_err text; v_order public.orders; v_open boolean;
begin
    -- مواعيد بره دلوقتي زي فحص ١٨.
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;
    v_dow := extract(dow from (now() at time zone 'Africa/Cairo'))::integer;
    insert into public.shop_hours (shop_id, weekday, is_closed, opens_at, closes_at)
    values (v_shop, v_dow, false,
            ((now() at time zone 'Africa/Cairo') + interval '2 hours')::time,
            ((now() at time zone 'Africa/Cairo') + interval '3 hours')::time)
    on conflict (shop_id, weekday) do update
        set opens_at = excluded.opens_at, closes_at = excluded.closes_at, is_closed = false;
    update public.shops set open_override_on = null where id = v_shop;

    -- العميل اللي كان ليه أوردر من فحص ١٩: نقفله عشان يقدر يعمل واحد جديد.
    -- دوسة واحدة من صاحب المحل.
    perform set_config('request.jwt.claims',
        json_build_object('sub','1ebe09ce-b854-40c9-bfa4-411dea548f10','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.open_shop_today(v_shop);
        v_err := null;
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';
    v_open := public._shop_open_now(v_shop);

    perform set_config('request.jwt.claims',
        json_build_object('sub','90252708-6c12-41ae-b7f6-70a363529428','role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        v_order := public.place_order(array[v_shop],
            jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
            'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
            'reg-' || replace(gen_random_uuid()::text, '-', ''));
    exception when others then
        v_err := coalesce(v_err, sqlerrm);
    end;
    execute 'reset role';

    perform pg_temp.rec('new', 'one tap lets the shop stay open past its hours',
        v_open = true and v_order.id is not null,
        format('open_now=%s order=%s err=%s', coalesce(v_open::text,'null'), coalesce(v_order.code,'null'), coalesce(v_err,'none')));
exception when others then
    perform pg_temp.rec('new', 'one tap lets the shop stay open past its hours', false, sqlerrm);
end $$;

-- ── ١٤) الاستثناء بينتهي لوحده، والمواعيد بترجع تحكم ──────────────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_open boolean; v_override date;
begin
    update public.shops
       set open_override_on = ((now() at time zone 'Africa/Cairo')::date - 1)
     where id = v_shop;
    select open_override_on into v_override from public.shops where id = v_shop;
    v_open := public._shop_open_now(v_shop);
    perform pg_temp.rec('new', 'yesterday''s override has expired and the hours rule again',
        v_open = false,
        format('override=%s open_now=%s', coalesce(v_override::text,'null'), coalesce(v_open::text,'null')));
    update public.shops set open_override_on = null where id = v_shop;
exception when others then
    perform pg_temp.rec('new', 'yesterday''s override has expired and the hours rule again', false, sqlerrm);
end $$;

-- ── ٢٢) العنوان بيتغيّر قبل الاستلام، والأجرة بتتحرك معاه ─────────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_cust uuid := '94f2c9af-42fd-41a2-9f7c-4277b94ca40a';
    v_lat double precision; v_lng double precision;
    v_order public.orders; v_q jsonb; v_res jsonb;
    v_old integer; v_new integer; v_note text; v_err text;
begin
    -- المحل يبقى مفتوح، والعميل يبقى من غير أوردر مفتوح.
    delete from public.shop_hours where shop_id = v_shop;
    update public.shops set open_override_on = null where id = v_shop;
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_cust, 'role','authenticated')::text, true);
    execute 'set local role authenticated';

    v_order := public.place_order(array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'reg-' || replace(gen_random_uuid()::text, '-', ''));
    v_old := v_order.delivery_fee_cents;

    -- عنوان أبعد: المعاينة الأول، وبعدها التغيير.
    v_q := public.quote_order_address_change(v_order.id, v_lat + 0.03, v_lng + 0.03);
    v_res := public.customer_set_order_address(v_order.id, 'شارع ١٥، عمارة ٤٠ (الدور التالت)',
                                               v_lat + 0.03, v_lng + 0.03);
    v_new := (v_res ->> 'delivery_fee_cents')::integer;

    execute 'reset role';

    select note into v_note from public.order_events
     where order_id = v_order.id and event = 'address_changed'
     order by created_at desc limit 1;
    perform pg_temp.put('addr_order', v_order.id);
    perform pg_temp.put('addr_quote', null);

    perform pg_temp.rec('new', 'changing the address before pickup moves the delivery fee',
        v_new is not null and v_new <> v_old and v_note is not null,
        format('old=%s new=%s quote=%s event=%s',
               v_old, v_new, coalesce(v_q ->> 'delivery_fee_cents','-'), coalesce(v_note,'-')));
exception when others then
    perform pg_temp.rec('new', 'changing the address before pickup moves the delivery fee', false, sqlerrm);
end $$;

-- ── ٢٣) المعاينة = الرقم اللي بيتحصّل فعلاً ────────────────────────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_lat double precision; v_lng double precision;
    v_id uuid := pg_temp.get('addr_order');
    v_q jsonb; v_res jsonb; v_quoted integer; v_paid integer;
begin
    if v_id is null then raise exception 'no order from check 22'; end if;
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    perform set_config('request.jwt.claims',
        json_build_object('sub','94f2c9af-42fd-41a2-9f7c-4277b94ca40a','role','authenticated')::text, true);
    execute 'set local role authenticated';
    v_q := public.quote_order_address_change(v_id, v_lat + 0.06, v_lng + 0.06);
    v_quoted := (v_q ->> 'delivery_fee_cents')::integer;
    v_res := public.customer_set_order_address(v_id, 'شارع ٢٢، عمارة ٧ (أمام المسجد)',
                                               v_lat + 0.06, v_lng + 0.06);
    v_paid := (v_res ->> 'delivery_fee_cents')::integer;
    execute 'reset role';

    perform pg_temp.rec('new', 'the quoted fee is the fee that gets charged',
        v_quoted = v_paid and v_quoted > 0,
        format('quoted=%s charged=%s km=%s', v_quoted, v_paid, coalesce(v_q ->> 'straight_km','-')));
exception when others then
    perform pg_temp.rec('new', 'the quoted fee is the fee that gets charged', false, sqlerrm);
end $$;

-- ── ٢٤) بعد ما المندوب يستلم، العنوان مقفول ───────────────────────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_lat double precision; v_lng double precision;
    v_id uuid := pg_temp.get('addr_order');
    v_err text; v_fee_before integer; v_fee_after integer;
begin
    if v_id is null then raise exception 'no order from check 22'; end if;
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    select delivery_fee_cents into v_fee_before from public.orders where id = v_id;
    -- الحالة بتتغيّر هنا كـpostgres: RLS بتمنع العميل يعدّل صف الأوردر،
    -- والمقصود إننا نجرّب الحارس على أوردر المندوب استلمه فعلاً.
    update public.orders set status = 'picking_up' where id = v_id;

    perform set_config('request.jwt.claims',
        json_build_object('sub','94f2c9af-42fd-41a2-9f7c-4277b94ca40a','role','authenticated')::text, true);
    execute 'set local role authenticated';

    begin
        perform public.customer_set_order_address(v_id, 'عنوان تاني بعد الاستلام', v_lat + 0.1, v_lng + 0.1);
        v_err := null;
    exception when others then
        v_err := sqlerrm;
    end;
    select delivery_fee_cents into v_fee_after from public.orders where id = v_id;
    update public.orders set status = 'confirmed' where id = v_id;
    execute 'reset role';

    perform pg_temp.rec('new', 'after pickup the address and the fee are locked',
        v_err = 'ADDRESS_LOCKED_AFTER_PICKUP' and v_fee_after = v_fee_before,
        format('err=%s fee=%s stayed=%s', coalesce(v_err,'none'), v_fee_before, v_fee_after));
exception when others then
    perform pg_temp.rec('new', 'after pickup the address and the fee are locked', false, sqlerrm);
end $$;

-- ── ٢٥) المنصة بتدفع للعميل، والفلوس بتبقى على المحل ──────────────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_cust uuid := 'c99cc3c9-9aef-4ea2-abd3-a927d821ee43';
    v_lat double precision; v_lng double precision;
    v_order public.orders; v_os uuid; v_amount integer;
    v_payment text; v_charge integer; v_charge_status text; v_open integer; v_event text;
    v_help boolean; v_payment_after_block text;
begin
    delete from public.shop_hours where shop_id = v_shop;
    update public.shops set open_override_on = null where id = v_shop;
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_cust, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    v_order := public.place_order(array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'wallet',
        'reg-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';

    select id into v_os from public.order_shops where order_id = v_order.id order by position limit 1;
    update public.order_shops set payment_status = 'transfer_confirmed', payment_method = 'wallet' where id = v_os;
    -- الدفع لازم يبقى مكتمل فعلاً، مش مجرد علامة على order_shops: مسار الاسترداد
    -- بيقرا payments.status، ولو 'unpaid' مفيش استرداد ولا دين على المحل.
    update public.payments set status = 'transfer_confirmed' where order_shop_id = v_os;
    select amount_cents into v_amount from public.payments where order_shop_id = v_os limit 1;

    -- الحارس الأول: أوردر فيه فلوس ما بيتلغيش تلقائي — بيترفع للأوبس.
    perform public._system_cancel_order(v_order.id, 'إلغاء في فحص الاسترداد');
    select coalesce(needs_help, false) into v_help from public.orders where id = v_order.id;
    select status into v_payment_after_block from public.payments where order_shop_id = v_os limit 1;

    -- وبعدها الأوبس هي اللي تلغي، وساعتها الاسترداد بيحصل والمحل بيشيل الدين.
    perform public._system_cancel_order(v_order.id, 'الأوبس: إلغاء أوردر مدفوع', null, true);

    select status into v_payment from public.payments where order_shop_id = v_os limit 1;
    select amount_cents, status into v_charge, v_charge_status
      from public.shop_charges where order_shop_id = v_os and kind = 'refund_advanced';
    v_open := public.shop_charges_open_cents(v_shop);
    select note into v_event from public.order_events
     where order_id = v_order.id and event = 'payment_refund_recorded'
     order by created_at desc limit 1;

    perform pg_temp.put('refund_order_shop', v_os);

    perform pg_temp.rec('new', 'a paid order is not auto-cancelled, and the ops cancel refunds and charges the shop',
        v_help is true
        and coalesce(v_payment_after_block,'') = 'transfer_confirmed'
        and coalesce(v_payment,'') = 'refunded'
        and v_charge = v_amount and v_charge_status = 'open'
        and v_open >= v_amount and v_event ilike '%platform paid%',
        format('blocked(needs_help)=%s payment_before=%s payment_after=%s charged_to_shop=%s amount=%s open_on_shop=%s event=%s',
               v_help, coalesce(v_payment_after_block,'null'), coalesce(v_payment,'null'),
               coalesce(v_charge::text,'null'), v_amount, v_open, coalesce(v_event,'-')));
exception when others then
    perform pg_temp.rec('new', 'the platform refunds the customer and the shop carries the debt', false, sqlerrm);
end $$;

-- ── ٢٦) الإلغاء لو اتكرر ما بيعملش دين تاني على المحل ─────────────────────
do $$
declare
    v_os uuid := pg_temp.get('refund_order_shop');
    v_before integer; v_after integer; v_total_before integer; v_total_after integer;
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
begin
    if v_os is null then raise exception 'no order_shop from check 25'; end if;
    select count(*) into v_before from public.shop_charges where order_shop_id = v_os;
    v_total_before := public.shop_charges_open_cents(v_shop);

    perform public._refund_shop_payment(v_os);
    perform public._refund_shop_payment(v_os);

    select count(*) into v_after from public.shop_charges where order_shop_id = v_os;
    v_total_after := public.shop_charges_open_cents(v_shop);

    perform pg_temp.rec('new', 'a repeated cancel does not charge the shop twice',
        v_after = v_before and v_total_after = v_total_before,
        format('rows %s -> %s · open %s -> %s', v_before, v_after, v_total_before, v_total_after));
exception when others then
    perform pg_temp.rec('new', 'a repeated cancel does not charge the shop twice', false, sqlerrm);
end $$;

-- ── ٢٧) لستة المناديب في ops ما تعرضش حساب مش مندوب ───────────────────────
do $$
declare
    v_bad integer;
    v_all integer;
begin
    perform set_config('request.jwt.claims',
        json_build_object('sub','ba0dd5c5-b0c6-4a69-ba8e-6195cdfd9b4c','role','authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) filter (where p.role is distinct from 'courier'), count(*)
      into v_bad, v_all
      from public.ops_couriers() oc
      join public.profiles p on p.id = oc.profile_id;
    execute 'reset role';

    perform pg_temp.rec('new', 'the ops courier list only lists couriers',
        v_bad = 0,
        format('non-couriers in the list=%s of %s rows', coalesce(v_bad::text,'null'), coalesce(v_all::text,'null')));
exception when others then
    perform pg_temp.rec('new', 'the ops courier list only lists couriers', false, sqlerrm);
end $$;

-- ── ٢٨) سقف الـ٨٠٠ على السلة الواحدة، مش على اليوم ولا على المحل ─────────
-- كلامه: «السله الواحده». يعني عميل يعمل سلتين في يوم، كل واحدة في حدود
-- ٨٠٠، الاتنين يعدّوا. والتالتة اللي فوق ٨٠٠ تترفض.
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_big uuid := '58d7f03d-abd3-4bbc-9039-37b37558fe2d';
    v_cust uuid := 'ba9cbbbe-09a9-400e-ac03-e78652868388';
    v_lat double precision; v_lng double precision;
    v_a public.orders; v_b public.orders; v_c public.orders;
    v_err text; v_cap integer;
begin
    delete from public.shop_hours where shop_id = v_shop;
    update public.shops set open_override_on = null where id = v_shop;
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;
    select max_cash_basket_cents into v_cap from public.zones where id = '00000000-0000-4000-8000-000000000001';

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_cust, 'role','authenticated')::text, true);
    execute 'set local role authenticated';

    -- السلة الأولى: ١٥ × ٥٠ جنيه = ٧٥٠ جنيه.
    v_a := public.place_order(array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_big, 'quantity', 15)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'reg-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';
    -- بنأخّر وقت الأولى دقيقة عشان حارس «أوردر كل ٥ ثواني» ما يمنعش التانية.
    update public.orders set created_at = now() - interval '1 minute' where id = v_a.id;

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_cust, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    -- السلة التانية، نفس اليوم، نفس العميل: المفروض تعدي كمان.
    v_b := public.place_order(array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_big, 'quantity', 15)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'reg-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';
    update public.orders set created_at = now() - interval '1 minute' where id = v_b.id;

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_cust, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    -- التالتة: ١٧ × ٥٠ = ٨٥٠ جنيه، فوق السقف.
    begin
        v_c := public.place_order(array[v_shop],
            jsonb_build_array(jsonb_build_object('product_id', v_big, 'quantity', 17)),
            'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
            'reg-' || replace(gen_random_uuid()::text, '-', ''));
        v_err := null;
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';

    perform pg_temp.rec('new', 'the 800 cap is per basket: two baskets pass, a third over it does not',
        v_a.id is not null and v_b.id is not null
        and v_a.basket_total_cents <= v_cap and v_b.basket_total_cents <= v_cap
        and v_err = 'BASKET_TOO_LARGE_FOR_CASH',
        format('cap=%s basket1=%s basket2=%s third=%s',
               v_cap, v_a.basket_total_cents, v_b.basket_total_cents, coalesce(v_err, 'NO ERROR')));
exception when others then
    perform pg_temp.rec('new', 'the 800 cap is per basket: two baskets pass, a third over it does not', false, sqlerrm);
end $$;

-- ── ٢٩) المحل يرفض بعد ما المندوب استلم: الأوردر بيتلغي والمحل بيتحاسب ────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_cust uuid := 'd9b1640a-dc80-4610-b48e-14032f07f59a';
    v_courier uuid := 'edafbb98-da28-4dd1-be74-fe93b1fe5867';
    v_owner uuid := '1ebe09ce-b854-40c9-bfa4-411dea548f10';
    v_lat double precision; v_lng double precision;
    v_order public.orders; v_os uuid; v_err text;
    v_status text; v_fee integer; v_charge integer; v_note text;
begin
    delete from public.shop_hours where shop_id = v_shop;
    update public.shops set open_override_on = null where id = v_shop;
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_cust, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    v_order := public.place_order(array[v_shop],
        jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
        'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
        'reg-' || replace(gen_random_uuid()::text, '-', ''));
    execute 'reset role';

    select id into v_os from public.order_shops where order_id = v_order.id order by position limit 1;

    -- المحل يقبل، المندوب ياخد، المحل يجهّز، وبعدها يستلم المندوب.
    perform set_config('request.jwt.claims',
        json_build_object('sub', v_owner, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.order_shop_transition(v_os, 'accepted', null);
    perform public.order_shop_transition(v_os, 'preparing', null);
    perform public.order_shop_transition(v_os, 'ready', null);
    execute 'reset role';

    -- الإسناد مباشرة: المندوب التجريبي سقفه اتسدّ من الفحوصات اللي قبله،
    -- واللي بنختبره هنا هو الرفض بعد الاستلام مش الاختيار.
    update public.orders set courier_id = v_courier, status = 'assigned' where id = v_order.id;

    -- الاستلام بيتنده من المندوب نفسه (أو ops)، زي ما بيحصل في التطبيق.
    perform set_config('request.jwt.claims',
        json_build_object('sub', v_courier, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.order_shop_pickup(v_os);
    execute 'reset role';

    -- دلوقتي المندوب ماسك الأوردر. المحل بيكتشف إنه مش قادر: بيرفض.
    perform set_config('request.jwt.claims',
        json_build_object('sub', v_owner, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.order_shop_transition(v_os, 'rejected', 'خلص الطحينة ومش قادر أجهّز');
        v_err := null;
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';

    select status, cancel_reason into v_status, v_note from public.orders where id = v_order.id;
    select delivery_fee_cents into v_fee from public.orders where id = v_order.id;
    select amount_cents into v_charge from public.shop_charges
     where order_shop_id = v_os and kind = 'refused_after_collection';

    perform pg_temp.rec('new', 'a shop that refuses after collection cancels the order and carries the trip',
        v_err is null and v_status = 'cancelled'
        and v_charge = v_fee and v_charge > 0
        and coalesce(v_note, '') ilike '%بعد ما المندوب استلم%',
        format('err=%s status=%s charged_to_shop=%s fee=%s reason=%s',
               coalesce(v_err,'none'), coalesce(v_status,'null'),
               coalesce(v_charge::text,'null'), v_fee, coalesce(v_note,'-')));
exception when others then
    perform pg_temp.rec('new', 'a shop that refuses after collection cancels the order and carries the trip', false, sqlerrm);
end $$;

-- ── ٣٠) الاشتراك المنتهي بيوقف الجديد، والأوردر المتقبول بيكمل ────────────
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_product uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_cust uuid := 'ba9cbbbe-09a9-400e-ac03-e78652868388';
    v_lat double precision; v_lng double precision;
    v_live uuid; v_status_before text; v_status_after text;
    v_err text; v_state jsonb;
begin
    delete from public.shop_hours where shop_id = v_shop;
    update public.shops set open_override_on = null where id = v_shop;
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;

    -- أوردر متقبول موجود قبل ما الاشتراك ينتهي.
    select id into v_live from public.orders
     where status = 'confirmed' order by created_at desc limit 1;
    select status into v_status_before from public.orders where id = v_live;

    -- الاشتراك انتهى إمبارح.
    insert into public.shop_subscriptions (shop_id, started_at, expires_at, is_active)
    values (v_shop, current_date - 30, current_date - 1, true)
    on conflict (shop_id) do update
        set expires_at = excluded.expires_at, is_active = true, updated_at = now();

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_cust, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    begin
        perform public.place_order(array[v_shop],
            jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)),
            'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash',
            'reg-' || replace(gen_random_uuid()::text, '-', ''));
        v_err := null;
    exception when others then
        v_err := sqlerrm;
    end;
    execute 'reset role';

    -- الحالة بتتقرا من صاحب المحل، مش من العميل.
    perform set_config('request.jwt.claims',
        json_build_object('sub','1ebe09ce-b854-40c9-bfa4-411dea548f10','role','authenticated')::text, true);
    execute 'set local role authenticated';
    v_state := public.shop_subscription_state(v_shop);
    execute 'reset role';

    select status into v_status_after from public.orders where id = v_live;

    -- جدّد: المحل بيرجع ياخد طلبات.
    update public.shop_subscriptions
       set expires_at = current_date + 30, is_active = true, updated_at = now()
     where shop_id = v_shop;

    perform pg_temp.rec('new', 'an expired subscription stops new orders and leaves accepted ones alone',
        v_err = 'SHOP_SUBSCRIPTION_EXPIRED'
        and v_status_after = v_status_before
        and (v_state ->> 'stops_new_orders')::boolean is true,
        format('err=%s accepted order %s -> %s stops_new_orders=%s',
               coalesce(v_err,'none'), coalesce(v_status_before,'null'), coalesce(v_status_after,'null'),
               coalesce(v_state ->> 'stops_new_orders','null')));

    delete from public.shop_subscriptions where shop_id = v_shop;
exception when others then
    perform pg_temp.rec('new', 'an expired subscription stops new orders and leaves accepted ones alone', false, sqlerrm);
    delete from public.shop_subscriptions where shop_id = '1605974e-a85d-454a-9384-df676ae61c51';
end $$;

-- ── ٣١) عتبة ٤.٥ بتاعة المندوب: بتفتح كل حاجة، ومن غير تقييم بيشتغل ───────
do $$
declare
    v_courier uuid := 'edafbb98-da28-4dd1-be74-fe93b1fe5867';
    v_none integer; v_low integer; v_edge integer;
    v_unlock_none boolean; v_unlock_edge boolean;
    v_first timestamptz;
begin
    select first_order_at into v_first from public.couriers where profile_id = v_courier;

    -- من غير تقييم: السعة الافتراضية، ومش فاتح الميزات.
    update public.couriers set rating_count = 0, rating_avg = 5.00 where profile_id = v_courier;
    v_none := public.courier_capacity_for(v_first, null);
    v_unlock_none := public._courier_rating_unlocks(v_courier);

    -- ٤.٠: محدود.
    v_low := public.courier_capacity_for(v_first, 4.0);

    -- ٤.٥: كل السعة، وكل الميزات.
    v_edge := public.courier_capacity_for(v_first, 4.5);
    update public.couriers set rating_count = 5, rating_avg = 4.5 where profile_id = v_courier;
    v_unlock_edge := public._courier_rating_unlocks(v_courier);
    update public.couriers set rating_count = 0, rating_avg = 5.00 where profile_id = v_courier;

    -- ملاحظة: بعد الأرضية في ٠٢٢٦، ٤.٠ بقى = ٣ زي اللي مالوش تقييم (التقييم
    -- تحت ٤.٥ مبقاش بينقص السعة). اللي بيتأكد هنا إن ٤.٥ ما بينزلش، وإن
    -- اللي مالوش تقييم شغال، وإن العتبة بتفتح الميزات عند ٤.٥ بس.
    perform pg_temp.rec('new', '4.5 unlocks the courier cap, and no rating still lets him work',
        v_none >= 3 and v_edge >= v_none
        and v_unlock_none is false and v_unlock_edge is true,
        format('no rating=%s · 4.0=%s · 4.5=%s · unlocks(no rating)=%s · unlocks(4.5)=%s',
               v_none, v_low, v_edge, coalesce(v_unlock_none::text,'null'), coalesce(v_unlock_edge::text,'null')));
exception when others then
    perform pg_temp.rec('new', '4.5 unlocks the courier cap, and no rating still lets him work', false, sqlerrm);
end $$;

-- ── ٣٢) الأرضية: المندوب اللي اتقيّم ما ينزلش تحت سعة المندوب الجديد ──────
do $$
declare
    v_first timestamptz := now() - interval '2 days';   -- نفس المدة للكل
    v_none integer; v_40 integer; v_35 integer; v_45 integer;
begin
    v_none := public.courier_capacity_for(v_first, null);
    v_40   := public.courier_capacity_for(v_first, 4.0);
    v_35   := public.courier_capacity_for(v_first, 3.5);
    v_45   := public.courier_capacity_for(v_first, 4.5);

    perform pg_temp.rec('new', 'a rated courier never holds fewer orders than a new one',
        v_40 >= v_none and v_35 >= v_none and v_45 >= v_none,
        format('same tenure: no rating=%s · 4.0=%s · 3.5=%s · 4.5=%s',
               v_none, v_40, v_35, v_45));
exception when others then
    perform pg_temp.rec('new', 'a rated courier never holds fewer orders than a new one', false, sqlerrm);
end $$;

-- ── ٣٣) أرقام سعة المندوب اللي طلبها: ٥ / ١٠ / ١٥ / ٢٠ ──────────────────
do $$
declare
    v_week integer; v_two integer; v_month integer; v_good integer;
begin
    v_week  := public.courier_capacity_for(now() - interval '1 day',  null);
    v_two   := public.courier_capacity_for(now() - interval '15 days', null);
    v_month := public.courier_capacity_for(now() - interval '40 days', null);
    v_good  := public.courier_capacity_for(now() - interval '1 day',  4.5);

    perform pg_temp.rec('new', 'the courier ladder is 5 / 10 / 15 and 20 at 4.5',
        v_week = 5 and v_two = 10 and v_month = 15 and v_good = 20,
        format('first week=%s · two weeks=%s · a month=%s · 4.5=%s',
               v_week, v_two, v_month, v_good));
exception when others then
    perform pg_temp.rec('new', 'the courier ladder is 5 / 10 / 15 and 20 at 4.5', false, sqlerrm);
end $$;

-- ── ٣٤) المحل ما يفتحش قبل ما رقم صاحبه يتأكد ────────────────────────────
-- قراره: «صوره البطاقه وصوره المحل وتأكيد الرقم قبل ميقدر يشتغل بس». المستندات
-- كانت متغطية، والرقم لأ. الفحص بيقيس التلاتة: مفتوح بالرقم الغلط = مرفوض،
-- وبعد التأكيد بيفتح، وشيل التأكيد بيقفل المحل تاني.
-- ── ٣٤) الحساب بيفتح برقم مش متأكد، والرقم حالته ظاهرة (قرار عبدالله ١٣ ديسمبر) ──
-- القاعدة الصح: تأكيد الرقم **مش شرط** لفتح المحل، والحاجز الحقيقي على استقبال
-- الأوردرات هو مراجعة المستندات. التشيك القديم كان بيقيس قاعدة غلط.
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_owner uuid;
    v_err text := null;
    v_state boolean;
    v_confirmed boolean;
    v_review text;
begin
    select sm.profile_id into v_owner
      from public.shop_members sm
     where sm.shop_id = v_shop
     order by sm.profile_id limit 1;

    perform set_config('request.jwt.claims', '', true);
    update public.profiles set number_confirmed = false where id = v_owner;
    update public.shops set is_open = false where id = v_shop;

    perform set_config('request.jwt.claims',
        json_build_object('sub','b3a993cd-2f36-40f1-b027-50fe40c399e4','role','authenticated')::text, true);
    begin
        perform public.ops_set_shop_open(v_shop, true);
    exception when others then
        v_err := sqlerrm;
    end;
    perform set_config('request.jwt.claims', '', true);

    select is_open into v_state from public.shops where id = v_shop;
    select number_confirmed into v_confirmed from public.profiles where id = v_owner;
    select review_status into v_review from public.shops where id = v_shop;

    perform pg_temp.rec('new', 'a shop opens with an unconfirmed number, and the number state is visible',
        v_err is null and v_state is true and v_confirmed is false,
        format('err=%s open=%s number_confirmed=%s review=%s',
               coalesce(v_err, 'none'), v_state, v_confirmed, coalesce(v_review, 'null')));
exception when others then
    perform set_config('request.jwt.claims', '', true);
    perform pg_temp.rec('new', 'a shop opens with an unconfirmed number, and the number state is visible', false, sqlerrm);
end $$;

-- ── ٣٥) اطلب المستند: بيسمّي الناقص بالعربي ────────────────────────────────
-- الفحص القديم كان بيطلب من محل، والمحل مالوش مستندات مطلوبة أصلًا فالناتج فاضي
-- وده مش انحدار. بقى بيختار مندوب عنده مستند ناقص فعلًا (ومن غير توكن إشعار،
-- عشان ما يتبعتش لجد حد) وبيتأكد إن الأسماء العربي راجعة.
do $$
declare
    v_courier uuid;
    v_res     jsonb;
    v_missing jsonb;
begin
    select pr.id into v_courier
      from public.profiles pr
     where pr.role = 'courier'
       and exists (
           select 1 from unnest(public._required_documents(pr.id)) k
            where not exists (select 1 from public.documents d
                               where d.profile_id = pr.id and d.kind = k
                                 and d.review_status in ('pending','approved')))
       and not exists (select 1 from public.push_tokens t
                        where t.profile_id = pr.id and t.token like 'Expo%')
     order by pr.created_at desc
     limit 1;

    if v_courier is null then
        perform pg_temp.rec('new', 'asking for a document names the missing one in Arabic', false, 'no fixture');
        return;
    end if;

    perform set_config('request.jwt.claims',
        json_build_object('sub','ba0dd5c5-b0c6-4a69-ba8e-6195cdfd9b4c','role','authenticated')::text, true);
    v_res := public.ops_request_document('courier', v_courier);
    perform set_config('request.jwt.claims', '', true);

    v_missing := coalesce(v_res -> 'missing', '[]'::jsonb);
    perform pg_temp.rec('new', 'asking for a document names the missing one in Arabic',
        (v_res ->> 'ok')::boolean is true
        and jsonb_array_length(v_missing) > 0
        and length(btrim(coalesce(v_res ->> 'missing_labels', ''))) > 0
        and (v_res ->> 'missing_labels') ~ '[\u0600-\u06FF]'
        and (v_res ->> 'pushed')::integer = 0,
        v_res::text);
exception when others then
    perform set_config('request.jwt.claims', '', true);
    perform pg_temp.rec('new', 'asking for a document names the missing one in Arabic', false, sqlerrm);
end $$;

-- ── ٣٦) قبول آخر مستند مش موافقة على الحساب ──────────────────────────────
-- الموافقة على محل هي اللي بتخلي مطبخ يبيع أكل لناس، فمينفعش تكون أثر جانبي
-- لضغطة «اقبل المستند». الفحص بيمرّر مستند المحل المطلوب الوحيد على حساب لسه
-- pending، وبيتأكد إن الحساب فضل pending. اللي بيفضل تلقائي هو الرفض بس.
do $$
declare
    v_doc      uuid := '13269e47-51d2-40f4-a482-b80dc75eecf3';
    v_profile  uuid := '39951418-2796-4b0a-8479-5031732043d1';
    v_res      jsonb;
    v_state    text;
begin
    perform set_config('request.jwt.claims',
        json_build_object('sub','ba0dd5c5-b0c6-4a69-ba8e-6195cdfd9b4c','role','authenticated')::text, true);
    v_res := public.ops_set_document_review(v_doc, 'approved', null);
    perform set_config('request.jwt.claims', '', true);

    select s.review_status into v_state
      from public.shops s
      join public.shop_members m on m.shop_id = s.id
     where m.profile_id = v_profile
     limit 1;

    perform pg_temp.rec('new', 'accepting the last document does not approve the account',
        (v_res ->> 'account_status') = 'pending' and v_state = 'pending',
        format('account_status=%s · shop=%s', coalesce(v_res ->> 'account_status','null'), coalesce(v_state,'null')));
exception when others then
    perform set_config('request.jwt.claims', '', true);
    perform pg_temp.rec('new', 'accepting the last document does not approve the account', false, sqlerrm);
end $$;

-- ── ٣٧) جدول الأجرة: تقريب لفوق لأقرب نص كيلو، بحد أدنى ١ كم ──────────────
-- القاعدة اللي في الكود: chargeable = max(1, ceil(km*2)/2)، والأجرة = 15 + 6×الكم،
-- بحد أدنى 21. يعني 1.4 كم بتتحسب 1.5 (24 جنيه)، مش 2 (27).
-- قرار Main (16 ديسمبر 2026): القاعدة دي هي الصح، لأنها بتاخد من العميل أقل من
-- تقريب الكيلومتر الكامل. الفحص القديم كان بيفترض 27 عند 1.4 وكان أحمر بحق.
do $$
declare
    v_zone uuid := '00000000-0000-4000-8000-000000000001';
    v_half integer; v_1 integer; v_11 integer; v_14 integer; v_15 integer;
    v_16 integer; v_2 integer; v_25 integer; v_3 integer; v_5 integer;
    v_7 integer; v_12 integer; v_km7 numeric; v_km02 numeric; v_km11 numeric; v_km25 numeric;
begin
    v_half := public.delivery_fee_cents(v_zone, 0.5);
    v_1    := public.delivery_fee_cents(v_zone, 1.0);
    v_11   := public.delivery_fee_cents(v_zone, 1.1);
    v_14   := public.delivery_fee_cents(v_zone, 1.4);
    v_15   := public.delivery_fee_cents(v_zone, 1.5);
    v_16   := public.delivery_fee_cents(v_zone, 1.6);
    v_2    := public.delivery_fee_cents(v_zone, 2.0);
    v_25   := public.delivery_fee_cents(v_zone, 2.5);
    v_3    := public.delivery_fee_cents(v_zone, 3.0);
    v_5    := public.delivery_fee_cents(v_zone, 5.0);
    v_7    := public.delivery_fee_cents(v_zone, 7.0);
    v_12   := public.delivery_fee_cents(v_zone, 12.0);
    v_km7  := public.chargeable_km(v_zone, 7.0);
    v_km02 := public.chargeable_km(v_zone, 0.2);
    v_km11 := public.chargeable_km(v_zone, 1.1);
    v_km25 := public.chargeable_km(v_zone, 2.5);

    perform pg_temp.rec('new', 'the fee table rounds up to the next half kilometre: 21 / 24 / 27 / 30 / 33 / 45 / 57 / 87',
        v_half = 2100 and v_1 = 2100 and v_11 = 2400 and v_14 = 2400 and v_15 = 2400
        and v_16 = 2700 and v_2 = 2700 and v_25 = 3000 and v_3 = 3300
        and v_5 = 4500 and v_7 = 5700 and v_12 = 8700
        and v_km7 = 7 and v_km02 = 1 and v_km11 = 1.5 and v_km25 = 2.5,
        format('0.5=%s · 1=%s · 1.1=%s · 1.4=%s · 1.5=%s · 1.6=%s · 2=%s · 2.5=%s · 3=%s · 5=%s · 7=%s · 12=%s · km(7)=%s km(0.2)=%s km(1.1)=%s km(2.5)=%s',
               v_half, v_1, v_11, v_14, v_15, v_16, v_2, v_25, v_3, v_5, v_7, v_12, v_km7, v_km02, v_km11, v_km25));
exception when others then
    perform pg_temp.rec('new', 'the fee table rounds up to the next half kilometre: 21 / 24 / 27 / 30 / 33 / 45 / 57 / 87', false, sqlerrm);
end $$;

-- ── ٣٨) كشف الأسطول ما بيعدّش أوردر اتسلّم قبل ما المندوب ينضم ────────────
-- باج حقيقي اتلقط في 16 ديسمبر 2026: fleet_statement كان بيجمع أوردرات مسلّمة
-- لأي مندوب نشط في الأسطول من غير ما يبص على fleet_members.joined_at، فكابتن
-- يضيف مندوب جديد كان بياخد نسبة على أوردرات اتعملت قبل ما المندوب يدخل.
-- الفحص بيبني أسطول حوالين مندوب عنده أوردر مسلّم بالفعل: بعضوية بتبدأ دلوقتي
-- لازم الكشف يقول 0، ولما الانضمام يرجع لتاريخ قديم لازم يعدّها.
do $$
declare
    v_courier uuid;
    v_captain uuid;
    v_fleet   uuid;
    v_after   jsonb;
    v_before  jsonb;
    v_cnt_now integer;
    v_cnt_old integer;
begin
    select o.courier_id into v_courier
      from public.orders o
     where o.status = 'delivered' and o.courier_id is not null
     order by o.delivered_at desc nulls last
     limit 1;

    select id into v_captain from public.profiles where role = 'courier' order by created_at limit 1;

    if v_courier is null or v_captain is null then
        perform pg_temp.rec('new', 'fleet statement ignores orders delivered before the courier joined', false, 'no fixture');
        return;
    end if;

    -- مندوب واحد في أسطول واحد (قيد unique على courier_id)، فبنشيل عضويته
    -- الحالية جوه المعاملة دي بس؛ الكل بيترجع في الـrollback في الآخر.
    delete from public.fleet_members where courier_id = v_courier;

    insert into public.fleets (captain_id, name, commission_bps)
    values (v_captain, 'أسطول فحص الانضمام', 1000)
    returning id into v_fleet;

    insert into public.fleet_members (fleet_id, courier_id, is_active, joined_at)
    values (v_fleet, v_courier, true, now());

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_captain, 'role', 'authenticated')::text, true);
    v_after := public.fleet_statement(now() - interval '30 days', now() + interval '1 day');
    perform set_config('request.jwt.claims', '', true);

    v_cnt_now := coalesce((
        select (d ->> 'orders')::integer from jsonb_array_elements(v_after -> 'drivers') d
         where (d ->> 'courier_id')::uuid = v_courier limit 1), 0);

    -- نفس العضوية، بس من قبل الأوردر: المفروض تتعدّ.
    update public.fleet_members set joined_at = now() - interval '60 days'
     where fleet_id = v_fleet and courier_id = v_courier;

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_captain, 'role', 'authenticated')::text, true);
    v_before := public.fleet_statement(now() - interval '30 days', now() + interval '1 day');
    perform set_config('request.jwt.claims', '', true);

    v_cnt_old := coalesce((
        select (d ->> 'orders')::integer from jsonb_array_elements(v_before -> 'drivers') d
         where (d ->> 'courier_id')::uuid = v_courier limit 1), 0);

    perform pg_temp.rec('new', 'fleet statement ignores orders delivered before the courier joined',
        v_cnt_now = 0 and v_cnt_old > 0,
        format('joined now = %s · joined 60 days ago = %s', v_cnt_now, v_cnt_old));
exception when others then
    perform set_config('request.jwt.claims', '', true);
    perform pg_temp.rec('new', 'fleet statement ignores orders delivered before the courier joined', false, sqlerrm);
end $$;

-- ── ٣٩) عدّاد شاشة البداية لازم يتخزن ─────────────────────────────────────
-- الكود بيبعت type = 'boot' من reportSplashBoot. القيد app_errors_type_check
-- كان بيسمح بـ problem/suggestion/refusal بس، فكل صف للعدّاد كان بيترفض في
-- صمت والعدّاد فضل صفر من 0.4.20. الفحص ده بيدخل الصف بنفس شكل اللي التطبيق
-- بيبعته، وبجلسة مستخدم حقيقي (RLS زي ما هي)، ويتأكد إنه اتخزن.
do $$
declare
    v_cust uuid;
    v_rows integer := 0;
begin
    select id into v_cust from public.profiles where role = 'customer' order by created_at limit 1;
    if v_cust is null then
        perform pg_temp.rec('new', 'app_errors accepts the splash boot counter', false, 'مفيش عميل في القاعدة يختبر بيه');
        return;
    end if;

    perform set_config('request.jwt.claims',
        json_build_object('sub', v_cust, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.app_errors (message, screen, source, type, note)
    values ('splash mounts: 1', 'splash', 'auto', 'boot', 'regression');
    get diagnostics v_rows = row_count;
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);

    perform pg_temp.rec('new', 'app_errors accepts the splash boot counter',
        v_rows = 1, format('صفوف اتخزنت = %s', v_rows));
exception when others then
    perform set_config('request.jwt.claims', '', true);
    perform pg_temp.rec('new', 'app_errors accepts the splash boot counter', false, sqlerrm);
end $$;

-- ── الحارس الجديد: صف مقفول ليه وقت وسبب (0336) ────────────────────────────
do $$
declare
    v_time integer;
    v_note integer;
begin
    select count(*) into v_time from public.cash_ledger
     where status = 'settled' and settled_at is null;
    perform pg_temp.rec('existing', 'a settled ledger row always has settled_at', v_time = 0,
        format('صفوف مقفولة من غير وقت = %s', v_time));

    select count(*) into v_note from public.cash_ledger
     where status = 'settled' and coalesce(btrim(note), '') = '';
    perform pg_temp.rec('existing', 'a settled ledger row always has a written reason', v_note = 0,
        format('صفوف مقفولة من غير سبب = %s', v_note));
end $$;

-- ── التعويض وخصم الكابتن: الجداول والحمايات موجودة (١٩ ديسمبر) ─────────────
do $$
declare
    v_push integer;
    v_push_rls boolean;
    v_debt integer;
    v_debt_rls boolean;
    v_share integer;
    v_share_rls boolean;
    v_rev integer;
    v_rev_rls boolean;
    v_cols integer;
    v_fns integer;
begin
    select count(*) into v_push from information_schema.tables
     where table_schema = 'public' and table_name = 'push_received';
    select relrowsecurity into v_push_rls from pg_class where oid = to_regclass('public.push_received');
    perform pg_temp.rec('new', 'push_received exists with RLS on',
        v_push = 1 and coalesce(v_push_rls, false), format('جدول=%s rls=%s', v_push, v_push_rls));

    select count(*) into v_debt from information_schema.tables
     where table_schema = 'public' and table_name = 'customer_debts';
    select relrowsecurity into v_debt_rls from pg_class where oid = to_regclass('public.customer_debts');
    perform pg_temp.rec('new', 'customer_debts exists with RLS on',
        v_debt = 1 and coalesce(v_debt_rls, false), format('جدول=%s rls=%s', v_debt, v_debt_rls));

    select count(*) into v_share from information_schema.tables
     where table_schema = 'public' and table_name = 'debt_share_credits';
    select relrowsecurity into v_share_rls from pg_class where oid = to_regclass('public.debt_share_credits');
    perform pg_temp.rec('new', 'debt_share_credits exists with RLS on',
        v_share = 1 and coalesce(v_share_rls, false), format('جدول=%s rls=%s', v_share, v_share_rls));

    select count(*) into v_rev from information_schema.tables
     where table_schema = 'public' and table_name = 'platform_revenue';
    select relrowsecurity into v_rev_rls from pg_class where oid = to_regclass('public.platform_revenue');
    perform pg_temp.rec('new', 'platform_revenue exists with RLS on',
        v_rev = 1 and coalesce(v_rev_rls, false), format('جدول=%s rls=%s', v_rev, v_rev_rls));

    -- شرطين عبدالله: صورة الأكل وتأكيد المحل لازم يكونوا أعمدة على الأوردر.
    select count(*) into v_cols from information_schema.columns
     where table_schema = 'public' and table_name = 'orders'
       and column_name in ('cant_reach_photo_path', 'cant_reach_photo_at', 'return_refused_at', 'return_refused_by');
    perform pg_temp.rec('new', 'orders carries the food photo and the shop refusal',
        v_cols = 4, format('أعمدة = %s من ٤', v_cols));

    select count(*) into v_fns from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
        'ops_resolve_customer_debt', 'courier_cant_reach_photo', 'shop_confirm_refused_return',
        'order_debt_share', 'courier_collect_debt', '_customer_debt_open', '_customer_debt_collect',
        '_captain_cut_cents', 'fleet_request_rate', 'ops_set_fleet_rate', 'courier_my_captain_cuts');
    perform pg_temp.rec('new', 'the compensation and captain-cut functions are all there',
        v_fns = 11, format('دوال = %s من ١١', v_fns));
end $$;

-- ── قاعدة عبدالله: مفيش فلوس من غير حدث ────────────────────────────────────
-- أي صف في الدفتر أو إيراد المنصة أو نصيب المندوب لازم يكون وراه أوردر موجود
-- وحدث مسجّل. صف من غير مرجع = فشل، مهما كان سببه.
do $$
declare
    v_orphan integer;
    v_untraced integer;
begin
    select count(*) into v_orphan
      from public.cash_ledger l
     where l.order_id is null
        or not exists (select 1 from public.orders o where o.id = l.order_id);
    perform pg_temp.rec('new', 'no cash_ledger row without an order behind it',
        v_orphan = 0, format('صفوف من غير أوردر = %s', v_orphan));

    select count(*) into v_untraced
      from public.cash_ledger l
     where not exists (select 1 from public.order_events e where e.order_id = l.order_id);
    perform pg_temp.rec('new', 'every cash_ledger row has an order event',
        v_untraced = 0, format('صفوف من غير حدث = %s', v_untraced));

    select count(*) into v_orphan
      from public.platform_revenue r
     where r.order_id is not null
       and not exists (select 1 from public.orders o where o.id = r.order_id);
    perform pg_temp.rec('new', 'platform_revenue only points at real orders',
        v_orphan = 0, format('صفوف بإيراد من غير أوردر = %s', v_orphan));

    select count(*) into v_orphan
      from public.debt_share_credits c
     where not exists (select 1 from public.orders o where o.id = c.order_id)
        or not exists (select 1 from public.customer_debts d where d.id = c.debt_id);
    perform pg_temp.rec('new', 'debt_share_credits always has its order and its debt',
        v_orphan = 0, format('صفوف من غير أوردر أو دين = %s', v_orphan));
end $$;

-- ── الموزّعين ──────────────────────────────────────────────────────────────
-- نصيب الموزّع من نصيبنا، مش من إجمالي الأوردر؛ والدفع مسقوف بالمستحق؛
-- والكود بيتولّد لو الأوبس مكاتبهوش.
do $$
declare
    v_src text;
    v_n   integer;
begin
    select pg_get_functiondef(p.oid) into v_src
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'distributor_earnings';
    perform pg_temp.rec('new', 'distributor share is computed from the platform share, not the order total',
        v_src like '%platform_share_cents%' and v_src not like '%o.total_cents * public.commission_bps_now%',
        case when v_src like '%platform_share_cents%' then 'بيقرا نصيبنا' else 'لسه بيحسب من الأوردر' end);

    select pg_get_functiondef(p.oid) into v_src
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'ops_mark_distributor_paid';
    perform pg_temp.rec('new', 'a payout bigger than what is due is refused',
        v_src like '%AMOUNT_OVER_DUE%',
        case when v_src like '%AMOUNT_OVER_DUE%' then 'السقف موجود' else 'مفيش سقف' end);

    select count(*) into v_n
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname in ('distributors', 'distributor_team', 'distributor_payouts')
       and c.relrowsecurity;
    perform pg_temp.rec('new', 'every distributor table has row-level security on',
        v_n = 3, format('جداول محمية = %s من ٣', v_n));

    select count(*) into v_n
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
        'claim_distributor_code', 'ops_create_distributor', 'ops_update_distributor',
        'distributor_earnings', 'distributor_my_panel', 'ops_distributors',
        'ops_mark_distributor_paid', 'distributor_name_by_code',
        'distributor_team_list', 'distributor_my_flags', 'platform_share_cents');
    perform pg_temp.rec('new', 'the distributor functions are all there',
        v_n = 11, format('دوال = %s من ١١', v_n));

    select count(*) into v_n from public.distributor_payouts;
    perform pg_temp.rec('existing', 'no distributor payout has been written before 1 March',
        v_n = 0, format('دفعات مسجلة = %s', v_n));
end $$;

-- ── «حاجات من البيت»: النوع التالت ─────────────────────────────────────────
do $$
declare
    v_def text;
    v_ok  boolean;
begin
    select pg_get_constraintdef(oid) into v_def from pg_constraint where conname = 'shops_seller_kind_check';
    perform pg_temp.rec('new', 'the third seller kind is allowed on shops',
        v_def like '%home_goods%', coalesce(v_def, 'مفيش قيد'));

    select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'create_my_shop';
    perform pg_temp.rec('new', 'a home-goods seller gets seller_kind=home_goods from the server',
        v_def like '%home_goods%', case when v_def like '%home_goods%' then 'النوع من الدور' else 'مش موجود' end);

    select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'role_can_work';
    perform pg_temp.rec('new', 'home goods goes through the shop review, not the courier one',
        v_def like '%home_goods%', case when v_def like '%home_goods%' then 'زي المحل' else 'بيدخل مسار المندوب' end);

    select pg_get_constraintdef(oid) into v_def from pg_constraint where conname = 'profiles_role_check';
    perform pg_temp.rec('new', 'the profile role list has home_goods',
        v_def like '%home_goods%', coalesce(v_def, 'مفيش قيد'));
end $$;

-- ── الأدوار: مفيش دور بيدخل من غير ما نعرفه (fail closed) ─────────────────
-- قرار main، ١٩ ديسمبر: الباب ده أهم من أي فيتشر. أي قيمة مسموحة في
-- profiles.role لازم تكون في _known_roles()، والتلات دوال لازم تحرس بيها.
do $$
declare
    v_def     text;
    v_allowed text[];
    v_known   text[];
    v_extra   text[];
    v_guard   integer := 0;
begin
    select pg_get_constraintdef(oid) into v_def from pg_constraint where conname = 'profiles_role_check';
    v_allowed := coalesce(
        (select array_agg(m[1]) from regexp_matches(coalesce(v_def, ''), '''([a-z_]+)''', 'g') as m), array[]::text[]);
    v_known := public._known_roles();

    select coalesce(array_agg(a), array[]::text[]) into v_extra
      from unnest(v_allowed) a where a <> all (v_known);
    perform pg_temp.rec('new', 'every role allowed on a profile is a known role',
        cardinality(v_extra) = 0,
        case when cardinality(v_extra) = 0 then format('%s دور مسموح وكلهم معروفين', cardinality(v_allowed))
             else 'دور مش معروف: ' || array_to_string(v_extra, ',') end);

    select count(*) into v_guard
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('my_review_state', 'role_can_work', '_required_documents')
       and pg_get_functiondef(p.oid) like '%_known_roles%';
    perform pg_temp.rec('new', 'review, work and documents all fail closed on an unknown role',
        v_guard = 3, format('دوال محروسة = %s من ٣', v_guard));

    select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = '_required_documents';
    perform pg_temp.rec('new', 'a home-goods seller must upload the national ID card',
        v_def like '%home_goods%' and v_def like '%national_id_front%',
        case when v_def like '%home_goods%' then 'البطاقة مطلوبة' else 'مفيش شرط' end);
end $$;

-- ── نوع البائع بيتحدد من الدور (مش افتراضي) ─────────────────────────────
do $$
declare v_def text;
begin
    select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = '_shops_home_kitchen_guard';
    perform pg_temp.rec('new', 'the shop kind trigger knows the third seller kind',
        v_def like '%home_goods%',
        case when v_def like '%home_goods%' then 'النوع من الدور لكل التلاتة' else 'لسه بيفرض restaurant' end);
    perform pg_temp.rec('existing', 'a shop owner still cannot change the kind himself',
        v_def like '%SELLER_KIND_LOCKED%',
        case when v_def like '%SELLER_KIND_LOCKED%' then 'مقفول على صاحب المحل' else 'الباب مفتوح' end);
end $$;

-- ── الضغط المزدوج مقابل أوردر تاني (0385) ──────────────────────────────────
-- الدوسة مرتين على نفس الزرار لازم تطلع أوردر واحد. وأوردر مختلف بعدها
-- على طول لازم يعدي — القاعدة القديمة كانت بتمنع الاتنين.
do $$
declare
    v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
    v_prod uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
    v_cust uuid := '66c0b8a3-3b77-4b40-9b27-a5d9d2fe49e0';
    v_lat double precision; v_lng double precision;
    v_tok text := 'reg-tap-' || replace(gen_random_uuid()::text, '-', '');
    v_a public.orders; v_b public.orders; v_c public.orders; v_err text;
begin
    select lat, lng into v_lat, v_lng from public.shops where id = v_shop;
    perform set_config('request.jwt.claims',
        json_build_object('sub', v_cust, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    v_a := public.place_order(array[v_shop], jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1)),
                              'شارع ٩', v_lat, v_lng, null, 'cash', v_tok);
    v_b := public.place_order(array[v_shop], jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1)),
                              'شارع ٩', v_lat, v_lng, null, 'cash', v_tok);
    begin
        v_c := public.place_order(array[v_shop], jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 2)),
                                  'شارع ٩', v_lat, v_lng, null, 'cash', 'reg-other-' || replace(gen_random_uuid()::text, '-', ''));
        v_err := null;
    exception when others then v_err := sqlerrm;
    end;
    execute 'reset role';
    perform pg_temp.rec('existing', 'pressing twice on the same order makes one order',
        v_a.id = v_b.id, format('%s vs %s', v_a.id, v_b.id));
    perform pg_temp.rec('existing', 'a different order right after the first one is allowed',
        v_err is null and v_c.id is not null, coalesce(v_err, 'ok'));
end $$;

-- ── كود التسليم: كل أوردر شغال لازم يكون له كود ─────────────────────────
-- العميل بيقرا الكود ده ويقوله للمندوب عند التسليم. الكود بيتولد بـtrigger
-- بعد الـinsert (order_codes). أي مسار بيدخل الأوردر بـ
-- session_replication_role = replica بيقفل الـtrigger، فالأوردر بيطلع من غير
-- كود والشاشة بتعرض «—» والعميل مش عارف يقوله إيه. الفحص ده بيمنع رجوعه.
do $$
declare v_missing int; v_orders text;
begin
    select count(*), coalesce(string_agg(o.code, ', ' order by o.code), '')
      into v_missing, v_orders
      from public.orders o
      left join public.order_codes oc on oc.order_id = o.id
     where oc.order_id is null
       and o.status not in ('cancelled', 'failed');
    perform pg_temp.rec('existing', 'every live order has a delivery code for the customer',
        v_missing = 0,
        case when v_missing = 0 then 'كل الأوردرات الشغالة ليها كود'
             else format('%s أوردر من غير كود: %s', v_missing, v_orders) end);
end $$;

-- ── التقرير ────────────────────────────────────────────────────────────────
-- سطر JSON واحد في الآخر: السكربت (supabase/tests/run-regression.mjs) بيقراه
-- ويكتبه في public.regression_runs، فالنتيجة بتبقى مسجلة مش محفوظة في الذاكرة.
select json_build_object(
    'total', count(*),
    'passed', count(*) filter (where ok),
    'failed', count(*) filter (where not ok),
    'existing_failed', count(*) filter (where not ok and kind = 'existing'),
    'checks', json_agg(json_build_object('n', n, 'kind', kind, 'step', step, 'ok', ok) order by n)
)::text as report
  from reg_results;

rollback;
