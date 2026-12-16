-- فحص: تقريب المسافة لنص كيلو (هجرة 0237).
--
-- الأرقام دي هي اللي قالها صاحب التطبيق بنفسه: لحد ١ كم = ٢١، ١.٥ = ٢٤،
-- ٢ = ٢٧، ٣ = ٣٣، ٥ = ٤٥، ٧ = ٥٧، ١٠ = ٧٥، ١٢ = ٨٧.
--
-- الفحص بينادي delivery_fee_cents الحقيقية (اللي بتستخدم chargeable_km
-- الحقيقية) على منطقة التشغيل، وبيفشل لو أي رقم اختلف. لو حد رجّع التقريب
-- لكيلو كامل، ١.٤ كم هترجع ٢٧ بدل ٢٤ والفحص هيقع.
do $$
declare
    v_zone uuid := '00000000-0000-4000-8000-000000000001';
    r      record;
    v_got  integer;
    bad    text := '';
begin
    for r in
        select * from (values
            (0.2::numeric, 2100), (1.0, 2100), (1.1, 2400), (1.4, 2400), (1.5, 2400),
            (1.6, 2700), (2.0, 2700), (2.5, 3000), (3.0, 3300), (5.0, 4500),
            (7.0, 5700), (10.0, 7500), (12.0, 8700)
        ) t(km, fee)
    loop
        v_got := public.delivery_fee_cents(v_zone, r.km);
        if v_got <> r.fee then
            bad := bad || format(' %s km => %s (لازم %s);', r.km, v_got, r.fee);
        end if;
    end loop;

    if bad <> '' then
        raise exception 'FEE_ROUNDING_CHECK_FAILED:%', bad;
    end if;
    raise notice 'fee rounding ok: نصف كيلو، ٢١ → ٨٧';
end $$;
