-- 0240: تنبيه للأوبس لما أوردر يبقى في إيد مندوب ومش بيتحرك.
--
-- قراره (١٦ ديسمبر): نفس حدود التذكيرات الموجودة — assigned بعد ٦٠ دقيقة،
-- picking_up بعد ٩٠، delivering بعد ١٥٠ — بس التنبيه يروح للأوبس كمان، مش
-- للمندوب والعميل بس. **مفيش إلغاء تلقائي ومفيش رجوع فلوس تلقائي**: ده فلوس
-- عميل ومحل ومش بتتحرك لوحدها، والأوبس هو اللي يقرر.
--
-- **مش بنستخدم `_notify_ops`** (شوف آخر الملف): التنبيه بيروح بـ`_fcm_send`
-- للبروفايلات اللي دورها ops (ده المسار الشغال بعد ما التوكنات بقت FCM)،
-- وبنفس الوقت على طابور تليجرام الأوبس.
--
-- اللي بيتغيّر: تلات بلوكات تنبيه جوه التلات لوب
-- بتاعة assigned/picking_up/delivering في `_order_age_reminders`. باقي الجسم
-- منقول من الدالة الشغالة حرفيًا (pg_get_functiondef) — نفس الحدود، نفس
-- التذكيرات، نفس الـcooldown (c_gap ١٠ دقايق، c_quiet دقيقتين).

CREATE OR REPLACE FUNCTION public._order_age_reminders(p_shop_minutes integer DEFAULT 15, p_courier_minutes integer DEFAULT 30, p_confirmed_minutes integer DEFAULT 30, p_assigned_minutes integer DEFAULT 60, p_picking_minutes integer DEFAULT 90, p_delivering_minutes integer DEFAULT 150)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_row        record;
    v_shop       integer := 0;
    v_no_courier integer := 0;
    v_assigned   integer := 0;
    v_picking    integer := 0;
    v_delivering integer := 0;
    v_reason     text;
    c_gap constant interval := interval '10 minutes';
    c_quiet constant interval := interval '2 minutes';
begin
    for v_row in
        select o.id, o.code, o.created_at,
               (select os.shop_id from public.order_shops os
                 where os.order_id = o.id and os.shop_id is not null
                 order by os.position limit 1) as shop_id
          from public.orders o
         where o.status = 'placed'
           and o.courier_id is null
           and o.created_at < now() - make_interval(mins => greatest(coalesce(p_shop_minutes, 15), 1))
           and o.updated_at < now() - c_quiet
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by o.created_at
         limit 50
    loop
        v_reason := format('المحل لسه ما ردش على الأوردر بعد %s دقيقة.',
                           greatest(coalesce(p_shop_minutes, 15), 1));
        perform public._order_delay(v_row.id, v_reason);
        if v_row.shop_id is not null then
            perform public._push_shop(
                v_row.shop_id,
                'أوردر مستني ردك',
                format('أوردر #%s مستني من %s دقيقة. العميل مستني، والوقت بيعدي.',
                       v_row.code,
                       (extract(epoch from (now() - v_row.created_at)) / 60)::int),
                v_row.id);
        end if;
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_shop := v_shop + 1;
    end loop;

    for v_row in
        select o.id, o.code, o.created_at, o.status
          from public.orders o
         where o.status in ('ready', 'confirmed')
           and o.courier_id is null
           and o.updated_at < now() - make_interval(
                 mins => greatest(coalesce(
                     case when o.status = 'ready' then p_courier_minutes else p_confirmed_minutes end, 30), 1))
           and o.updated_at < now() - c_quiet
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by o.updated_at
         limit 50
    loop
        v_reason := case when v_row.status = 'ready'
                         then 'الأوردر جاهز ومستني مندوب ياخده.'
                         else 'المحل قبل الأوردر ومستني مندوب ياخده.' end;
        perform public._order_delay(v_row.id, v_reason);
        perform public._notify('status', v_row.id, 'ready');
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_no_courier := v_no_courier + 1;
    end loop;

    for v_row in
        select o.id, o.code, o.courier_id, o.customer_id, o.assigned_at, o.updated_at
          from public.orders o
         where o.status = 'assigned'
           and coalesce(o.assigned_at, o.updated_at) < now() - make_interval(mins => greatest(coalesce(p_assigned_minutes, 60), 1))
           and o.updated_at < now() - c_quiet
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by coalesce(o.assigned_at, o.updated_at)
         limit 50
    loop
        v_reason := 'المندوب خد الأوردر والمحل لسه بيجهّزه.';
        perform public._order_delay(v_row.id, v_reason);
        if v_row.courier_id is not null then
            perform public._push_to_profile(v_row.courier_id, 'المحل لسه بيجهّز',
                format('أوردر #%s مستني من المحل. كلّم المحل، أو خد رحلة تانية وهو بيجهّز.', v_row.code),
                v_row.id);
        end if;
        perform public._push_customer_order(v_row.id, 'أوردرك اتأخر شوية',
            'المندوب وصل المحل والمحل لسه بيجهّز. بنتابع.', 'delay');
        -- نفس حدود التذكير، بس للأوبس كمان: أوردر في إيد مندوب ومش بيتحرك
        -- لازم حد يشوفه. مفيش إلغاء ولا رجوع فلوس تلقائي — الأوبس هو اللي يقرر.
        perform public._fcm_send(
            (select array_agg(p.id) from public.profiles p where p.role = 'ops'),
            'أوردر واقف مع مندوب',
            format('أوردر #%s: المندوب خده من %s دقيقة والمحل لسه بيجهّز.',
                   v_row.code,
                   (extract(epoch from (now() - coalesce(v_row.assigned_at, v_row.updated_at))) / 60)::int),
            jsonb_build_object('order_id', v_row.id));
        perform public._ops_tg_enqueue(format('أوردر واقف مع مندوب: %s', format('أوردر #%s: المندوب خده من %s دقيقة والمحل لسه بيجهّز.',
                   v_row.code,
                   (extract(epoch from (now() - coalesce(v_row.assigned_at, v_row.updated_at))) / 60)::int)));
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_assigned := v_assigned + 1;
    end loop;

    for v_row in
        select o.id, o.code, o.courier_id, o.customer_id, o.updated_at
          from public.orders o
         where o.status = 'picking_up'
           and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_picking_minutes, 90), 1))
           and o.updated_at < now() - c_quiet
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by o.updated_at
         limit 50
    loop
        v_reason := 'المندوب في مرحلة الاستلام من وقت طويل.';
        perform public._order_delay(v_row.id, v_reason);
        if v_row.courier_id is not null then
            perform public._push_to_profile(v_row.courier_id, 'استلام متأخر',
                format('أوردر #%s لسه في مرحلة الاستلام. كلّم المحل أو العميل.', v_row.code),
                v_row.id);
        end if;
        perform public._push_customer_order(v_row.id, 'أوردرك اتأخر شوية',
            'المندوب لسه بيستلم من المحل. تقدر تكلمه من شاشة الأوردر.', 'delay');
        perform public._fcm_send(
            (select array_agg(p.id) from public.profiles p where p.role = 'ops'),
            'استلام متأخر',
            format('أوردر #%s: المندوب في مرحلة الاستلام من %s دقيقة.',
                   v_row.code,
                   (extract(epoch from (now() - v_row.updated_at)) / 60)::int),
            jsonb_build_object('order_id', v_row.id));
        perform public._ops_tg_enqueue(format('استلام متأخر: %s', format('أوردر #%s: المندوب في مرحلة الاستلام من %s دقيقة.',
                   v_row.code,
                   (extract(epoch from (now() - v_row.updated_at)) / 60)::int)));
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_picking := v_picking + 1;
    end loop;

    for v_row in
        select o.id, o.code, o.courier_id, o.customer_id, o.updated_at
          from public.orders o
         where o.status = 'delivering'
           and o.updated_at < now() - make_interval(mins => greatest(coalesce(p_delivering_minutes, 150), 1))
           and o.updated_at < now() - c_quiet
           and (o.delay_reminded_at is null or o.delay_reminded_at < now() - c_gap)
         order by o.updated_at
         limit 50
    loop
        v_reason := 'المندوب في الطريق للعميل من وقت طويل.';
        perform public._order_delay(v_row.id, v_reason);
        perform public._push_customer_order(v_row.id, 'المندوب في الطريق',
            'المندوب لسه في الطريق. تقدر تكلمه من شاشة الأوردر.', 'delay');
        if v_row.courier_id is not null then
            perform public._push_to_profile(v_row.courier_id, 'العميل مستني',
                format('أوردر #%s لسه في الطريق. كلّم العميل لو محتاج توصل.', v_row.code),
                v_row.id);
        end if;
        perform public._fcm_send(
            (select array_agg(p.id) from public.profiles p where p.role = 'ops'),
            'مندوب في الطريق من وقت طويل',
            format('أوردر #%s: المندوب في الطريق للعميل من %s دقيقة.',
                   v_row.code,
                   (extract(epoch from (now() - v_row.updated_at)) / 60)::int),
            jsonb_build_object('order_id', v_row.id));
        perform public._ops_tg_enqueue(format('مندوب في الطريق من وقت طويل: %s', format('أوردر #%s: المندوب في الطريق للعميل من %s دقيقة.',
                   v_row.code,
                   (extract(epoch from (now() - v_row.updated_at)) / 60)::int)));
        update public.orders set delay_reminded_at = now() where id = v_row.id;
        v_delivering := v_delivering + 1;
    end loop;

    return jsonb_build_object(
        'shop_unanswered', v_shop,
        'no_courier', v_no_courier,
        'assigned_waiting', v_assigned,
        'picking_late', v_picking,
        'delivering_late', v_delivering,
        'cancelled', 0
    );
end $function$;

-- ملاحظة اتقفلت في الطريق: `_notify_ops` و`_push_to_profile` و
-- `_push_customer_order` كلهم بيفلتروا `t.token like 'Expo%'`، والتوكنات
-- الحقيقية بقت FCM (هجرة 0236 وقفت Expo). يعني أي تنبيه بيروح من التلاتة
-- دول مش واصل لحد. `_fcm_send` هو المسار الشغال. دي حاجة لوحدها (تغيير
-- التلات دوال) ومش جوه الهجرة دي.
