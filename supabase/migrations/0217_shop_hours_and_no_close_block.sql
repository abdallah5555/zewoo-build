-- 0217: المحل يقدر يوقف الطلبات الجديدة وهو شغال على اللي واخده،
--       وساعات الشغل بقت لكل محل، والتذكير ما يتكررش ورا إشعار حالته.
--
-- القرارات (١٥ ديسمبر، صاحب التطبيق):
--   «هوا ميقدرش يقفل الا لما يخلص الاوردرات المقبوله الي عندو، هوا بس يقدر يخلي
--    نفسو غير متاح علشان ميقبلش تاني إنما لازم يخلص الي وافق عليه»
--   «نخلي كل محل وحاجات البيت هي الي تكتب مواعيد الفتح والقفل... مش اجباري
--    بردو علشان لو هوا عايز يتأخر عن معادو ف تبقا ف ايدو ومش عايزين نربطهم»
--
-- اللي بيتغيّر:
--   ١) _shop_open_guard: كانت بترفض إن المحل يبقى غير متاح وله أوردر شغال
--      (SHOP_HAS_LIVE_ORDER). ده عكس القرار: الأوردر المقبول بيكمل عادي،
--      والمحل له حق يوقف الطلبات الجديدة في أي وقت. الحارس بقى بيسجّل وقت
--      التغيير بس، وما بيمنعش.
--   ٢) shop_hours: ساعات الشغل لكل محل، اختيارية. من غير صفوف = مفتوح دايماً.
--      الساعات بتوقف الطلبات الجديدة بس، وما بتلمسش أي أوردر متقبول.
--   ٣) _shop_open_now: هل المحل جوه مواعيده دلوقتي (بتوقيت القاهرة).
--   ٤) _order_age_reminders: ما تبعتش تذكير تأخير ورا إشعار حالة لسه طالع
--      (أي حركة على الأوردر في آخر دقيقتين بتبقى بعتت إشعارها بنفسها).
--
-- مفيش صف بيتلمس، ومفيش عمود بيتشال، ومفيش دالة بتتشال.

-- ── ١) المحل يوقف الطلبات الجديدة وهو شغال على اللي واخده ───────────────────
create or replace function public._shop_open_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.is_open is distinct from old.is_open then
        -- قبل كده كان بيرفض هنا لو فيه أوردر شغال (SHOP_HAS_LIVE_ORDER).
        -- القرار: الأوردر المقبول بيكمل لحد آخره، والوقوف بيوقف الطلبات
        -- الجديدة بس، فمفيش سبب يمنع صاحب المحل من إنه يوقف الاستقبال.
        new.open_changed_at := now();
    end if;
    return new;
end $function$;

-- ── ٢) ساعات الشغل ─────────────────────────────────────────────────────────
-- weekday بنفس اتفاق Postgres: ٠ = الأحد … ٦ = السبت (extract(dow)).
-- الشاشة بتعرض من السبت، والترتيب شغل عرض مش شغل داتا.
create table if not exists public.shop_hours (
    shop_id    uuid    not null references public.shops(id) on delete cascade,
    weekday    integer not null check (weekday between 0 and 6),
    is_closed  boolean not null default false,
    opens_at   time    not null default '10:00',
    closes_at  time    not null default '22:00',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (shop_id, weekday)
);

comment on table public.shop_hours is
  'ساعات شغل المحل. اختيارية: من غير صفوف المحل مفتوح دايماً. الساعات بتوقف الطلبات الجديدة بس، وما بتلغي ولا بتمنع أوردر متقبول.';

alter table public.shop_hours enable row level security;

drop policy if exists shop_hours_read on public.shop_hours;
create policy shop_hours_read on public.shop_hours
    for select using (true);

drop policy if exists shop_hours_write on public.shop_hours;
create policy shop_hours_write on public.shop_hours
    for all
    using (exists (select 1 from public.shop_members sm
                    where sm.shop_id = shop_hours.shop_id
                      and sm.profile_id = auth.uid()))
    with check (exists (select 1 from public.shop_members sm
                         where sm.shop_id = shop_hours.shop_id
                           and sm.profile_id = auth.uid()));

grant select on public.shop_hours to anon, authenticated;
grant insert, update, delete on public.shop_hours to authenticated;

-- ── ٣) هل المحل جوه مواعيده دلوقتي ─────────────────────────────────────────
create or replace function public._shop_open_now(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    with today as (
        select extract(dow from (now() at time zone 'Africa/Cairo'))::integer as dow,
               (now() at time zone 'Africa/Cairo')::time as at
    )
    select case
        -- مفيش مواعيد = مفتوح دايماً (مش إجباري).
        when not exists (select 1 from public.shop_hours h where h.shop_id = p_shop_id) then true
        else coalesce((
            select case
                when h.is_closed then false
                -- مواعيد بتعدي نص الليل: من ١٠ بالليل لـ ٢ الصبح.
                when h.closes_at < h.opens_at then
                    (select at from today) >= h.opens_at or (select at from today) < h.closes_at
                else
                    (select at from today) >= h.opens_at and (select at from today) < h.closes_at
            end
              from public.shop_hours h, today
             where h.shop_id = p_shop_id and h.weekday = today.dow
        ), true)
    end;
$function$;

revoke all on function public._shop_open_now(uuid) from public;
grant execute on function public._shop_open_now(uuid) to anon, authenticated;

-- ── ٤) الساعات بتوقف الطلبات الجديدة ───────────────────────────────────────
-- على سطر المحل في الأوردر، عشان أي مسار بيعمل أوردر يعدي من هنا. من غير
-- صفوف ساعات، الشرط ده ما بيعملش حاجة.
create or replace function public._shop_hours_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.shop_id is not null and not public._shop_open_now(new.shop_id) then
        raise exception 'SHOP_CLOSED_NOW';
    end if;
    return new;
end $function$;

drop trigger if exists order_shops_hours_guard on public.order_shops;
create trigger order_shops_hours_guard
    before insert on public.order_shops
    for each row execute function public._shop_hours_guard();

-- ── ٥) التذكير ما يتكررش ورا إشعار حالة ────────────────────────────────────
-- نفس دالة ٠٢١٦ بالحرف، وزاد في كل لوب شرط: الأوردر اللي اتحرك في آخر دقيقتين
-- إشعاره طلع خلاص من مسار الحالة، فتذكير التأخير بيسكت عنه.
create or replace function public._order_age_reminders(
    p_shop_minutes integer default 15,
    p_courier_minutes integer default 30,
    p_confirmed_minutes integer default 30,
    p_assigned_minutes integer default 60,
    p_picking_minutes integer default 90,
    p_delivering_minutes integer default 150
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
