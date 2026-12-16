-- 0125: رسالة تشجيع واحدة في اليوم للناس اللي مش فاتحة التطبيق.
--
-- نفس شروط الكارت اللي في التطبيق (src/lib/nudges.ts)، من نفس البيانات:
--   محل معندوش أوردر النهاردة  -> اعمل عرض
--   عميل عنده عروض في منطقه     -> شوف العروض
--   مندوب فيه سلات مستنية       -> افتح السلات
-- ونفس القواعد: مفيش رسالة بين ١١ بالليل و٨ الصبح بتوقيت القاهرة، وواحدة
-- بالكتير لكل شخص في اليوم، وزرار واحد لكل رسالة.
--
-- كل رقم في الرسالة محسوب من جداولنا وقت الإرسال، ومفيش رقم ثابت مكتوب.

begin;

create table if not exists public.daily_nudges (
    profile_id uuid not null references public.profiles(id) on delete cascade,
    kind text not null check (kind in ('shop', 'customer', 'courier')),
    day date not null,
    sent_at timestamptz not null default now(),
    primary key (profile_id, day)
);
revoke all on public.daily_nudges from public, anon, authenticated;


-- إشعار بشاشة واحدة يفتحها: كل رسالة ليها زرار واحد وشاشة واحدة.
create or replace function public._push_route(p_profile_id uuid, p_title text, p_body text, p_route text)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_messages jsonb;
begin
    if p_profile_id is null then return; end if;
    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', p_title,
               'body', p_body,
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('kind', 'daily', 'route', p_route)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = p_profile_id
       and t.token like 'Expo%';
    if v_messages is null then return; end if;
    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
end $$;
revoke all on function public._push_route(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.send_daily_nudges(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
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

    -- ١) محل معندوش ولا أوردر النهاردة.
    for r in
        select distinct sm.profile_id, s.id as shop_id
          from public.shops s
          join public.shop_members sm on sm.shop_id = s.id and sm.is_owner
         where s.review_status = 'approved'
           and not exists (
                select 1 from public.order_shops os
                  join public.orders o on o.id = os.order_id
                 where os.shop_id = s.id
                   and o.status not in ('cancelled', 'failed')
                   and (o.placed_at at time zone 'Africa/Cairo')::date = v_day)
           and not exists (select 1 from public.daily_nudges d
                            where d.profile_id = sm.profile_id and d.day = v_day)
    loop
        insert into public.daily_nudges (profile_id, kind, day) values (r.profile_id, 'shop', v_day);
        perform public._push_route(
            r.profile_id,
            'النهاردة لسه مفيش أوردر',
            'يوم هادي. اعمل عرض صغير على حاجة، هتبان للناس في الرئيسية.',
            '/catalogue');
        v_sent := v_sent + 1;
    end loop;

    -- ٢) مندوب وفيه سلات مستنية.
    select count(*) into v_count from public.orders o where public.courier_order_claimable(o.id);
    if v_count > 0 then
        for r in
            select c.profile_id
              from public.couriers c
             where c.review_status = 'approved' and not c.is_suspended
               and not exists (select 1 from public.daily_nudges d
                                where d.profile_id = c.profile_id and d.day = v_day)
        loop
            insert into public.daily_nudges (profile_id, kind, day) values (r.profile_id, 'courier', v_day);
            perform public._push_route(
                r.profile_id,
                format('فيه %s أوردر مستني في منطقتك', v_count),
                'انزل متاح وشوفهم. أول واحد بياخدهم.',
                '/courier');
            v_sent := v_sent + 1;
        end loop;
    end if;

    -- ٣) عميل عنده عروض في منطقته: نفس تعريف العرض في التطبيق
    -- (سعر قبل الخصم أعلى من السعر الحالي).
    for r in
        select p.id as profile_id,
               coalesce((select o.zone_id from public.orders o
                          where o.customer_id = p.id
                          order by o.placed_at desc limit 1),
                        (select z.id from public.zones z where z.is_active order by z.created_at limit 1)) as zone_id
          from public.profiles p
         where (p.role = 'customer' or p.also_customer)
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

        insert into public.daily_nudges (profile_id, kind, day) values (r.profile_id, 'customer', v_day);
        perform public._push_route(
            r.profile_id,
            format('فيه %s حاجة عليها عرض في منطقتك', v_count),
            format('أرخصها %s بـ%s جنيه بدل %s.',
                   btrim(coalesce(v_cheap, '')),
                   round(v_cheap_p / 100.0),
                   round(coalesce(v_cheap_c, 0) / 100.0)),
            '/offers');
        v_sent := v_sent + 1;
    end loop;

    return v_sent;
end $$;

revoke all on function public.send_daily_nudges(timestamptz) from public, anon, authenticated;

do $$
begin
    if exists (select 1 from cron.job where jobname = 'daily-nudges') then
        perform cron.unschedule('daily-nudges');
    end if;
    perform cron.schedule('daily-nudges', '0 15 * * *', 'select public.send_daily_nudges()');
exception when others then
    raise notice 'cron not available: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
