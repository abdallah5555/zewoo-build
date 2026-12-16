-- 0123: التطبيق مش ميت — التوفّر لسه حقيقي، بس الأوردر اللي مالوش حد بيشد الناس.
--
-- ١) مندوب مش متاح وبيوصل أوردر ومفيش أي مندوب متاح: بيتبعت تنبيه لأقرب ٣
--    مناديب مش متاحين، ودوسة واحدة (courier_accept_nudge) بتخليه متاح
--    وبتفتحله الأوردر.
-- ٢) محل مقفول بيوصله إن فيه أوردر مستني، ومحلش يقدر يقفل وعليه أوردر حي.
-- ٣) التنبيهات محدودة: واحد لكل شخص كل ١٥ دقيقة، ومفيش تنبيهات بالليل.
--    الأرقام في app_settings: nudge_window_minutes, nudge_quiet_start_hour,
--    nudge_quiet_end_hour, nudge_max_couriers — تتغير من غير كود.
-- ٤) المندوب اللي ماسك أوردر ما يقدرش يبقى مش متاح لحد ما يسلّم أو الأوردر يتفك.
-- ٥) الأوبس بيشوف المتاح والمش متاح ووقت آخر تغيير.

begin;

alter table public.couriers add column if not exists availability_changed_at timestamptz not null default now();
alter table public.shops add column if not exists open_changed_at timestamptz not null default now();
alter table public.app_settings add column if not exists nudge_window_minutes integer not null default 15;
alter table public.app_settings add column if not exists nudge_quiet_start_hour integer not null default 23;
alter table public.app_settings add column if not exists nudge_quiet_end_hour integer not null default 8;
alter table public.app_settings add column if not exists nudge_max_couriers integer not null default 3;

create table if not exists public.availability_nudges (
    id bigserial primary key,
    target_profile_id uuid not null references public.profiles(id) on delete cascade,
    shop_id uuid references public.shops(id) on delete cascade,
    order_id uuid references public.orders(id) on delete cascade,
    kind text not null check (kind in ('courier', 'shop')),
    sent_at timestamptz not null default now()
);
create index if not exists availability_nudges_recent
    on public.availability_nudges (target_profile_id, kind, sent_at desc);
revoke all on public.availability_nudges from public, anon, authenticated;

-- هل ينفع نبعت تنبيه دلوقتي؟ لا بالليل، ولا لو فيه تنبيه بنفس النوع في النافذة.
create or replace function public._nudge_allowed(p_profile_id uuid, p_kind text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_window integer;
    v_start  integer;
    v_end    integer;
    v_hour   integer;
begin
    select coalesce(nudge_window_minutes, 15),
           coalesce(nudge_quiet_start_hour, 23),
           coalesce(nudge_quiet_end_hour, 8)
      into v_window, v_start, v_end
      from public.app_settings limit 1;
    v_window := coalesce(v_window, 15);
    v_start  := coalesce(v_start, 23);
    v_end    := coalesce(v_end, 8);

    v_hour := extract(hour from (now() at time zone 'Africa/Cairo'))::integer;
    if v_start > v_end then
        if v_hour >= v_start or v_hour < v_end then return false; end if;
    else
        if v_hour >= v_start and v_hour < v_end then return false; end if;
    end if;

    return not exists (
        select 1 from public.availability_nudges n
         where n.target_profile_id = p_profile_id
           and n.kind = p_kind
           and n.sent_at > now() - make_interval(mins => v_window));
end $$;
revoke all on function public._nudge_allowed(uuid, text) from public, anon, authenticated;

create or replace function public._push_nudge(p_profile_id uuid, p_title text, p_body text, p_order_id uuid)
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
               'data', jsonb_build_object('order_id', p_order_id, 'kind', 'courier_nudge')))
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
revoke all on function public._push_nudge(uuid, text, text, uuid) from public, anon, authenticated;

-- مفيش مندوب متاح؟ ننده على أقرب اللي مش متاحين.
create or replace function public._nudge_couriers_for_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_lat double precision;
    v_lng double precision;
    v_max integer;
    r record;
begin
    if not public.courier_order_claimable(p_order_id) then return; end if;
    if exists (select 1 from public.couriers
                where is_available and not is_suspended and review_status = 'approved') then
        return;
    end if;

    select coalesce(
             (select sh.lat from public.order_shops os
                join public.shops sh on sh.id = os.shop_id
               where os.order_id = p_order_id and os.shop_id is not null
               limit 1),
             o.delivery_lat),
           coalesce(
             (select sh.lng from public.order_shops os
                join public.shops sh on sh.id = os.shop_id
               where os.order_id = p_order_id and os.shop_id is not null
               limit 1),
             o.delivery_lng)
      into v_lat, v_lng
      from public.orders o where o.id = p_order_id;

    select coalesce(nudge_max_couriers, 3) into v_max from public.app_settings limit 1;
    v_max := coalesce(v_max, 3);

    for r in
        select c.profile_id
          from public.couriers c
          join public.courier_locations cl on cl.courier_id = c.profile_id
         where c.review_status = 'approved'
           and not c.is_suspended
           and not c.is_available
           and public._nudge_allowed(c.profile_id, 'courier')
         order by (cl.lat - v_lat) ^ 2 + (cl.lng - v_lng) ^ 2
         limit v_max
    loop
        insert into public.availability_nudges (target_profile_id, order_id, kind)
        values (r.profile_id, p_order_id, 'courier');
        perform public._push_nudge(r.profile_id,
                                   'أوردر مستني في منطقتك',
                                   'دوس تبقى متاح وتشوفه',
                                   p_order_id);
    end loop;
end $$;
revoke all on function public._nudge_couriers_for_order(uuid) from public, anon, authenticated;

-- دوسة واحدة من التنبيه: متاح + الأوردر.
create or replace function public.courier_accept_nudge(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    if not exists (select 1 from public.couriers
                    where profile_id = auth.uid() and review_status = 'approved' and not is_suspended) then
        raise exception 'COURIER_NOT_APPROVED';
    end if;
    if not public.courier_order_claimable(p_order_id) then
        raise exception 'ORDER_NOT_AVAILABLE_ANYMORE';
    end if;
    update public.couriers
       set is_available = true, availability_changed_at = now()
     where profile_id = auth.uid();
    return public.courier_basket(p_order_id);
end $$;

-- المندوب ماسك أوردر؟ ما يبقاش مش متاح غير لما يخلص.
create or replace function public.courier_set_availability(p_available boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_suspended boolean;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    select is_suspended into v_suspended from public.couriers where profile_id = auth.uid();
    if not found then raise exception 'COURIER_NOT_FOUND'; end if;
    if coalesce(v_suspended, false) and p_available then raise exception 'COURIER_SUSPENDED'; end if;
    -- الأوردر اللي ماسكه لسه عايش: مش مسلّم ولا ملغي. الكليم بقى بيحصل
    -- والأوردر لسه confirmed (المحل ما خلّصش)، فالحالة لوحدها مش كفاية.
    if not p_available and exists (
        select 1 from public.orders
         where courier_id = auth.uid()
           and status not in ('delivered', 'cancelled', 'failed')) then
        raise exception 'COURIER_HAS_LIVE_ORDER';
    end if;
    update public.couriers
       set is_available = p_available, availability_changed_at = now()
     where profile_id = auth.uid();
end $$;

-- المحل ما يقفلش وعليه أوردر حي.
create or replace function public._shop_open_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if new.is_open is distinct from old.is_open then
        if not new.is_open and exists (
            select 1 from public.order_shops os
              join public.orders o on o.id = os.order_id
             where os.shop_id = new.id
               and os.status in ('pending', 'accepted', 'preparing', 'ready')
               and o.status not in ('delivered', 'cancelled', 'failed')) then
            raise exception 'SHOP_HAS_LIVE_ORDER';
        end if;
        new.open_changed_at := now();
    end if;
    return new;
end $$;

drop trigger if exists shops_open_guard on public.shops;
create trigger shops_open_guard
    before update on public.shops
    for each row execute function public._shop_open_guard();

-- الأوبس: مين متاح ومين لأ، وآخر تغيير.
drop function if exists public.ops_couriers();
create function public.ops_couriers()
returns table(profile_id uuid, full_name text, phone text, is_available boolean, is_suspended boolean,
              review_status text, rating_avg numeric, rating_count integer, capacity_stops integer,
              open_cash_cents integer, cancelled_debt_cents integer, earnings_open_cents integer,
              earnings_settled_cents integer, active_orders integer, delivered_orders integer,
              last_seen_at timestamptz, created_at timestamptz, availability_changed_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $ops_couriers$
begin
    perform public._ops_guard();
    return query
    select k.profile_id, p.full_name, p.phone, k.is_available, k.is_suspended, k.review_status,
           k.rating_avg, k.rating_count, k.capacity_stops,
           public.courier_open_cash_cents(k.profile_id),
           public.courier_cancelled_debt_cents(k.profile_id),
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'open'
                        and l.kind = 'courier_delivery_earning'), 0),
           coalesce((select sum(l.amount_cents)::int from public.cash_ledger l
                      where l.courier_id = k.profile_id and l.status = 'settled'
                        and l.kind = 'courier_delivery_earning'), 0),
           coalesce((select count(distinct o.id)::int from public.orders o
                      where o.courier_id = k.profile_id
                        and o.status in ('assigned', 'picking_up', 'delivering')), 0),
           coalesce((select count(*)::int from public.orders o
                      where o.courier_id = k.profile_id and o.status = 'delivered'), 0),
           (select cl.seen_at from public.courier_locations cl where cl.courier_id = k.profile_id) as last_seen_at, k.created_at,
           k.availability_changed_at
      from public.couriers k join public.profiles p on p.id = k.profile_id
     order by k.created_at desc;
end $ops_couriers$;



drop function if exists public.ops_shops(text);
create function public.ops_shops(p_search text default null)
returns table(id uuid, name text, category text, is_open boolean, phone text, address_text text,
              review_status text, rating_avg numeric, rating_count integer, orders_count integer,
              products_count integer, members_count integer, created_at timestamptz,
              open_changed_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $ops_shops$
begin
    perform public._ops_guard();
    return query
    select s.id, s.name, s.category, s.is_open, s.phone, s.address_text,
           s.review_status,
           coalesce((select round(avg(r.stars)::numeric, 2) from public.shop_ratings r where r.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.shop_ratings r where r.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.order_shops os where os.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.products p where p.shop_id = s.id), 0),
           coalesce((select count(*)::int from public.shop_members m where m.shop_id = s.id), 0),
           s.created_at,
           s.open_changed_at
      from public.shops s
     where (p_search is null or p_search = '' or s.name ilike '%' || p_search || '%' or s.phone ilike '%' || p_search || '%')
     order by s.created_at desc;
end $ops_shops$;


-- البوش العادي بيروح للمتاحين بس. اللي مش متاح بياخد تنبيه واحد محدود بدل كده.
create or replace function public._push_couriers_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
    v_order    public.orders;
    v_ids      uuid[];
    v_messages jsonb;
begin
    if not public.courier_order_claimable(p_order_id) then return; end if;

    select * into v_order from public.orders where id = p_order_id;

    select array_agg(profile_id) into v_ids
      from public.couriers
     where review_status = 'approved' and not is_suspended and is_available;
    if v_ids is not null and array_length(v_ids, 1) is not null then
        select jsonb_agg(jsonb_build_object(
                   'to', t.token,
                   'title', 'أوردر جديد في المنطقة',
                   'body', format('#%s · %s جنيه ليك', v_order.code, v_order.delivery_fee_cents / 100),
                   'sound', 'default',
                   'priority', 'high',
                   'channelId', 'orders',
                   'data', jsonb_build_object('order_id', v_order.id)))
          into v_messages
          from public.push_tokens t
         where t.profile_id = any(v_ids)
           and t.token like 'Expo%';
        if v_messages is not null then
            perform net.http_post(
                url := 'https://exp.host/--/api/v2/push/send',
                headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
                body := v_messages,
                timeout_milliseconds := 5000
            );
        end if;
    end if;

    -- مفيش حد متاح ياخده؟ ننده على اللي مش متاحين.
    perform public._nudge_couriers_for_order(p_order_id);
end $$;
revoke all on function public._push_couriers_order(uuid) from public, anon, authenticated;

create or replace function public._notify(
    p_kind text,
    p_order_id uuid,
    p_status text default null,
    p_shop_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public, net, pg_temp
as $notify$
declare
    v_order    public.orders;
    v_ids      uuid[];
    v_title    text;
    v_body     text;
    v_messages jsonb;
begin
    select * into v_order from public.orders where id = p_order_id;
    if v_order.id is null then return; end if;

    if p_kind = 'placed' then
        -- المحل صاحب السطر هو اللي بيسمع، وقت ما السطر بتاعه يتكتب.
        -- المحل المقفول لازم يعرف برضه إن فيه أوردر مستني، بس مش كل شوية
        -- ومش بالليل. إشعار المحل المفتوح زي ما هو.
        if exists (select 1 from public.shops s where s.id = p_shop_id and not s.is_open) then
            select array_agg(distinct sm.profile_id) into v_ids
              from public.shop_members sm
             where sm.shop_id = p_shop_id
               and public._nudge_allowed(sm.profile_id, 'shop');
            if v_ids is not null and array_length(v_ids, 1) is not null then
                insert into public.availability_nudges (target_profile_id, shop_id, order_id, kind)
                select unnest(v_ids), p_shop_id, v_order.id, 'shop';
            end if;
            v_title := 'أوردر مستني والمحل مقفول';
            v_body  := format('أوردر #%s · افتح المحل عشان يوصلك', v_order.code);
        else
            select array_agg(distinct sm.profile_id) into v_ids
              from public.shop_members sm
             where sm.shop_id = p_shop_id;
            v_title := 'أوردر جديد';
            v_body  := format('أوردر #%s · %s جنيه', v_order.code, v_order.total_cents / 100);
        end if;

    elsif p_status = 'ready' then
        -- الأوردر بقى جاهز ومستني مندوب. مش «باسكت جديد»: المندوب شافه وقت ما
        -- المحل قبل، فالتاني لازم يقول حاجة جديدة — إنه جاهز للاستلام.
        -- ولو حد ماسك الأوردر خلاص، مفيش أي إشعار: مش محتاج تحريض على حاجة
        -- معاه أصلاً.
        if v_order.courier_id is not null then return; end if;
        select array_agg(profile_id) into v_ids
          from public.couriers
         where is_available and not is_suspended and review_status = 'approved';
        v_title := 'أوردر جاهز للاستلام';
        v_body  := format('#%s · %s جنيه ليك · مستني مندوب', v_order.code, v_order.delivery_fee_cents / 100);

    elsif p_status = 'assigned' and v_order.courier_id is not null then
        v_ids   := array[v_order.courier_id, v_order.customer_id];
        v_title := 'باسكت اتسند';
        v_body  := format('#%s · %s جنيه ليك', v_order.code, v_order.delivery_fee_cents / 100);

    else
        v_ids   := array[v_order.customer_id];
        v_title := format('أوردر #%s', v_order.code);
        v_body  := 'حالة الأوردر: ' || coalesce(
            case p_status
                when 'confirmed'  then 'اتأكد'
                when 'ready'      then 'جاهز'
                when 'picking_up' then 'المندوب بيستلم'
                when 'delivering' then 'المندوب في الطريق إليك'
                when 'delivered'  then 'اتسلّم'
                when 'failed'     then 'فشل'
                when 'cancelled'  then 'اتلغى'
                else p_status
            end, p_status);
    end if;

    if v_ids is null or array_length(v_ids, 1) is null then return; end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', v_title,
               'body', v_body,
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('order_id', v_order.id)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = any(v_ids)
       and t.token like 'Expo%';

    if v_messages is null then return; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
exception
    when others then
        -- A failed push must never block an order.
        null;
end $notify$;

notify pgrst, 'reload schema';
commit;
