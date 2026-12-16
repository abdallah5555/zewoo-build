-- بوابة واحدة لتنبيهات الأوبس على الموبايل: أي أوردر طرف من أطرافه حساب
-- تجربة ما يبعتش push لحساب الأوبس.
--
-- ليه: المالك استلم تنبيهات على موبايله عن أوردرات تجربة واقفة. الحساب نفسه
-- (role='ops') هو موبايله، فأي تنبيه لأي أوردر تجريبي بيوصله.
--
-- القاعدة: **الافتراضي إننا نبعت**. البوابة بترجع فاضي بس لما نتأكد إن الأوردر
-- تجريبي: محل الأوردر `is_test`، أو العميل `is_test`، أو المندوب `is_test`.
-- أي حالة مش معروفة (أوردر مش موجود، بروفايل مش موجود، عمود null) = التنبيه
-- بيوصل. الغلط في اتجاه إن تنبيه حقيقي ما يوصلش أسوأ بكتير من تنبيه زيادة.
--
-- التليجرام مالوش علاقة: قناة مشتركة مش موبايل حد، والتنبيه لازم يتسجل فيها.

create or replace function public._ops_recipients(p_order_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  with o as (
    select id, customer_id, courier_id from public.orders where id = p_order_id
  ),
  test_order as (
    select 1
      from o
     where exists (
             select 1
               from public.order_shops os
               join public.shops s on s.id = os.shop_id
              where os.order_id = o.id and s.is_test
           )
        or exists (select 1 from public.profiles p where p.id = o.customer_id and p.is_test)
        or exists (select 1 from public.profiles p where p.id = o.courier_id and p.is_test)
  )
  select case
           when exists (select 1 from test_order) then array[]::uuid[]
           else (select coalesce(array_agg(p.id), array[]::uuid[])
                   from public.profiles p
                  where p.role = 'ops' and not coalesce(p.is_test, false))
         end;
$$;

comment on function public._ops_recipients(uuid) is
  'حسابات الأوبس اللي تتبعت لها تنبيهات الموبايل على الأوردر ده. فاضية لو الأوردر تجريبي، وبترجع الكل لو مش متأكدين.';

revoke all on function public._ops_recipients(uuid) from public, anon, authenticated;

create or replace function public._order_age_reminders(
  p_shop_minutes integer default 15,
  p_courier_minutes integer default 30,
  p_confirmed_minutes integer default 30,
  p_assigned_minutes integer default 60,
  p_picking_minutes integer default 90,
  p_delivering_minutes integer default 150
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$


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
        select o.id, o.code, o.courier_id, o.customer_id, o.assigned_at, o.updated_at,
               o.ops_alert_count, o.delay_reminded_at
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
        -- تنبيه الأوبس على الموبايل: مرتين لكل أوردر وبس — واحدة أول ما يعدّي
        -- الوقت، وتذكير واحد بعد ٣٠ دقيقة، وبعدها صفر. الأوردر بيفضل ظاهر على
        -- شاشة الأوبس كإنذار. ٦ تنبيهات في الساعة على نفس الأوردر بتعلّم
        -- الناس تتجاهل التنبيهات كلها، وساعتها التنبيه الحقيقي بيضيع.
        if v_row.ops_alert_count < 2
           and (v_row.ops_alert_count = 0 or v_row.delay_reminded_at < now() - interval '30 minutes') then
        perform public._fcm_send(
            public._ops_recipients(v_row.id),
            'أوردر واقف مع مندوب',
            format('أوردر #%s: المندوب خده من %s دقيقة والمحل لسه بيجهّز.',
                   v_row.code,
                   (extract(epoch from (now() - coalesce(v_row.assigned_at, v_row.updated_at))) / 60)::int),
            jsonb_build_object('order_id', v_row.id));
        perform public._ops_tg_enqueue(format('أوردر واقف مع مندوب: %s', format('أوردر #%s: المندوب خده من %s دقيقة والمحل لسه بيجهّز.',
                   v_row.code,
                   (extract(epoch from (now() - coalesce(v_row.assigned_at, v_row.updated_at))) / 60)::int)));
        update public.orders set ops_alert_count = ops_alert_count + 1 where id = v_row.id;
        end if;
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
            public._ops_recipients(v_row.id),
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
            public._ops_recipients(v_row.id),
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
end 

$fn$;

revoke all on function public._order_age_reminders(integer, integer, integer, integer, integer, integer) from public, anon, authenticated;
