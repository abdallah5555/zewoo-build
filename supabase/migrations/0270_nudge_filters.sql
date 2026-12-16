-- 0270: فلتر التوكن الصح + استبعاد حسابات التجربة من رسائل التشجيع.
--
-- العيب اللي اتصلح: send_daily_nudges كانت بتشترط `token like 'Expo%'`،
-- والتوكنات دلوقتي FCM خام (مش Expo). يعني ولا توكن في القاعدة كان بيمرق من
-- الفلتر، والدالة كانت هتفضل ترجع صفر للأبد حتى مع مستخدمين حقيقيين.
-- والتاني: مفيش `is_test` في أي فرع، فأول حساب تجربة على موبايل كان هياخد
-- رسالة تشجيع. الاتنين اتصلحوا هنا من غير أي تغيير في نص الرسائل ولا في توقيتها.

CREATE OR REPLACE FUNCTION public.send_daily_nudges(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'net', 'pg_temp'
AS $function$
declare
    v_local   timestamp;
    v_hour    integer;
    v_day     date;
    v_sent    integer := 0;
    v_count   integer;
    v_cheap   text;
    v_cheap_p integer;
    v_cheap_c integer;
    r         record;
begin
    v_local := p_now at time zone 'Africa/Cairo';
    v_hour  := extract(hour from v_local)::integer;
    -- نفس ساعة الهدوء اللي في التطبيق: ٢٣ لـ ٨.
    if v_hour >= 23 or v_hour < 8 then return 0; end if;
    v_day := v_local::date;

    -- ١) محل معندوش ولا أوردر النهاردة، وعنده توكن.
    for r in
        select distinct sm.profile_id, s.id as shop_id
          from public.shops s
          join public.shop_members sm on sm.shop_id = s.id and sm.is_owner
         where s.review_status = 'approved'
           and not exists (select 1 from public.profiles px where px.id = sm.profile_id and px.is_test)
           and exists (select 1 from public.push_tokens t
                        where t.profile_id = sm.profile_id and length(t.token) >= 40)
           and not exists (
                select 1 from public.order_shops os
                  join public.orders o on o.id = os.order_id
                 where os.shop_id = s.id
                   and o.status not in ('cancelled', 'failed')
                   and (o.placed_at at time zone 'Africa/Cairo')::date = v_day)
           and not exists (select 1 from public.daily_nudges d
                            where d.profile_id = sm.profile_id and d.day = v_day)
    loop
        if public._push_route(
            r.profile_id,
            'النهاردة لسه مفيش أوردر',
            'يوم هادي. اعمل عرض صغير على حاجة، هتبان للناس في الرئيسية.',
            '/catalogue') then
            insert into public.daily_nudges (profile_id, kind, day) values (r.profile_id, 'shop', v_day)
            on conflict do nothing;
            if found then v_sent := v_sent + 1; end if;
        end if;
    end loop;

    -- ٢) مندوب عنده توكن وفيه سلات مستنية.
    select count(*) into v_count from public.orders o where public.courier_order_claimable(o.id);
    if v_count > 0 then
        for r in
            select c.profile_id
              from public.couriers c
             where c.review_status = 'approved' and not c.is_suspended
               and not exists (select 1 from public.profiles px where px.id = c.profile_id and px.is_test)
               and exists (select 1 from public.push_tokens t
                            where t.profile_id = c.profile_id and length(t.token) >= 40)
               and not exists (select 1 from public.daily_nudges d
                                where d.profile_id = c.profile_id and d.day = v_day)
        loop
            if public._push_route(
                r.profile_id,
                format('فيه %s أوردر مستني في منطقتك', v_count),
                'انزل متاح وشوفهم. أول واحد بياخدهم.',
                '/courier') then
                insert into public.daily_nudges (profile_id, kind, day) values (r.profile_id, 'courier', v_day)
                on conflict do nothing;
                if found then v_sent := v_sent + 1; end if;
            end if;
        end loop;
    end if;

    -- ٣) عميل عنده توكن وعنده عروض في منطقته: نفس تعريف العرض في التطبيق
    -- (سعر قبل الخصم أعلى من السعر الحالي).
    for r in
        select p.id as profile_id,
               coalesce((select o.zone_id from public.orders o
                          where o.customer_id = p.id
                          order by o.placed_at desc limit 1),
                        (select z.id from public.zones z where z.is_active order by z.created_at limit 1)) as zone_id
          from public.profiles p
         where (p.role = 'customer' or p.also_customer)
          and not p.is_test
           and exists (select 1 from public.push_tokens t
                        where t.profile_id = p.id and length(t.token) >= 40)
           and not exists (select 1 from public.daily_nudges d
                            where d.profile_id = p.id and d.day = v_day)
    loop
        if r.zone_id is null then continue; end if;

        select count(*),
               (array_agg(pr.name order by pr.price_cents))[1],
               (array_agg(pr.price_cents order by pr.price_cents))[1],
               (array_agg(pr.compare_price_cents order by pr.price_cents))[1]
          into v_count, v_cheap, v_cheap_p, v_cheap_c
          from public.products pr
          join public.shops s on s.id = pr.shop_id
         where s.zone_id = r.zone_id
           and s.review_status = 'approved'
           and pr.is_available
           and coalesce(pr.compare_price_cents, 0) > pr.price_cents;

        if coalesce(v_count, 0) = 0 then continue; end if;

        if public._push_route(
            r.profile_id,
            format('فيه %s حاجة عليها عرض في منطقتك', v_count),
            format('أرخصها %s بـ%s جنيه بدل %s.',
                   btrim(coalesce(v_cheap, '')),
                   round(v_cheap_p / 100.0),
                   round(coalesce(v_cheap_c, 0) / 100.0)),
            '/offers') then
            insert into public.daily_nudges (profile_id, kind, day) values (r.profile_id, 'customer', v_day)
            on conflict do nothing;
            if found then v_sent := v_sent + 1; end if;
        end if;
    end loop;

    return v_sent;
end $function$
