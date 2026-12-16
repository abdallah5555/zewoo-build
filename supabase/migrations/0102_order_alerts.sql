-- كل أوردر جديد، ومندوب بياخد أوردر، وأوردر بيتلغي، وأوردر قاعد مستني مندوب
-- بيوصلوا لتليجرام الأوبس على طول. الإشعار بيمشي في نفس الطابور اللي إشعارات
-- "حد طلب يكلم حد" بتمشي فيه (ops_tg_outbox)، فبيطلع بنفس الترتيب ونفس الشكل.

create table if not exists public.ops_tg_order_alerts (
    order_id   uuid not null,
    kind       text not null,
    created_at timestamptz not null default now(),
    primary key (order_id, kind)
);

-- اسم المحل: المحلات اللي ليها حساب، أو الاسم الحر بتاع "اشتريلي".
create or replace function public._ops_tg_order_shop_name(p_order_id uuid)
returns text
language sql
stable
as $$
    select string_agg(coalesce(s.name, os.adhoc_shop_name, 'محل مش معروف'), ' + ' order by os.position)
      from public.order_shops os
      left join public.shops s on s.id = os.shop_id
     where os.order_id = p_order_id;
$$;

create or replace function public._ops_tg_order_kind(p_kind text)
returns text
language sql
immutable
as $$
    select case coalesce(p_kind, 'shop')
        when 'buy_for_me' then 'اشتريلي'
        when 'parcel'     then 'طرد'
        else 'عادي'
    end;
$$;

create or replace function public._ops_tg_order_placed()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
    v_body   text;
    v_shop   text;
    v_name   text;
    v_phone  text;
begin
    if new.status <> 'placed' then return null; end if;

    v_shop  := public._ops_tg_order_shop_name(new.id);
    select p.full_name, p.phone into v_name, v_phone from public.profiles p where p.id = new.customer_id;

    v_body := '<b>أوردر جديد #' || public._ops_tg_escape(new.code) || '</b> · '
              || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
              || E'\n' || 'النوع: ' || public._ops_tg_order_kind(new.kind)
              || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'))
              || E'\n' || 'العميل: ' || public._ops_tg_escape(coalesce(v_name, '—'))
              || coalesce(' · ' || public._ops_tg_escape(v_phone), '')
              || E'\n' || 'العنوان: ' || public._ops_tg_escape(left(coalesce(new.delivery_address_text, '—'), 160))
              || E'\n' || 'الحساب: ' || (new.total_cents / 100) || ' جنيه · التوصيل '
              || (new.delivery_fee_cents / 100) || ' · ' || coalesce(new.payment_mode, 'كاش');

    perform public._ops_tg_enqueue(v_body);
    return null;
end $$;

create or replace function public._ops_tg_order_status()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
    v_body text;
    v_shop text;
    v_name text;
    v_phone text;
begin
    if new.status is not distinct from old.status then return null; end if;

    if new.status = 'assigned' then
        v_shop := public._ops_tg_order_shop_name(new.id);
        select p.full_name, p.phone into v_name, v_phone
          from public.couriers c join public.profiles p on p.id = c.profile_id
         where c.profile_id = new.courier_id;

        v_body := '<b>مندوب خد أوردر #' || public._ops_tg_escape(new.code) || '</b> · '
                  || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
                  || E'\n' || 'المندوب: ' || public._ops_tg_escape(coalesce(v_name, '—'))
                  || coalesce(' · ' || public._ops_tg_escape(v_phone), '')
                  || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'));
        perform public._ops_tg_enqueue(v_body);

    elsif new.status = 'cancelled' then
        v_shop := public._ops_tg_order_shop_name(new.id);
        v_body := '<b>أوردر #' || public._ops_tg_escape(new.code) || ' اتلغى</b> · '
                  || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
                  || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'))
                  || E'\n' || 'الحساب كان: ' || (new.total_cents / 100) || ' جنيه';
        perform public._ops_tg_enqueue(v_body);
    end if;

    return null;
end $$;

-- أوردر قاعد مستني مندوب: بيتنده مرة واحدة لكل أوردر، مش كل دقيقة.
create or replace function public._ops_tg_stale_orders(p_minutes integer default 10)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
    v_row   record;
    v_count integer := 0;
    v_mins  integer;
    v_shop  text;
begin
    for v_row in
        select o.*
          from public.orders o
         where o.status = 'placed'
           and o.courier_id is null
           and o.created_at < now() - make_interval(mins => greatest(coalesce(p_minutes, 10), 1))
           and not exists (
                 select 1 from public.ops_tg_order_alerts a
                  where a.order_id = o.id and a.kind = 'stale')
         order by o.created_at
         limit 20
    loop
        insert into public.ops_tg_order_alerts (order_id, kind)
        values (v_row.id, 'stale')
        on conflict do nothing;
        continue when not found;

        v_mins := greatest(1, floor(extract(epoch from (now() - v_row.created_at)) / 60)::integer);
        v_shop := public._ops_tg_order_shop_name(v_row.id);

        perform public._ops_tg_enqueue(
            '<b>أوردر #' || public._ops_tg_escape(v_row.code) || ' لسه مستني مندوب</b> · عدّى '
            || v_mins || ' دقيقة'
            || E'\n' || 'المحل: ' || public._ops_tg_escape(coalesce(v_shop, '—'))
            || E'\n' || 'الحساب: ' || (v_row.total_cents / 100) || ' جنيه');
        v_count := v_count + 1;
    end loop;

    return v_count;
end $$;

drop trigger if exists orders_tg_placed on public.orders;
create trigger orders_tg_placed
    after insert on public.orders
    for each row execute function public._ops_tg_order_placed();

drop trigger if exists orders_tg_status on public.orders;
create trigger orders_tg_status
    after update of status on public.orders
    for each row execute function public._ops_tg_order_status();

revoke all on function public._ops_tg_stale_orders(integer) from public;
grant execute on function public._ops_tg_stale_orders(integer) to service_role;

-- دفع للأوبس على نفس الحدثين. الدفع للمحل والمندوب والعميل موجود بالفعل في _notify.
create or replace function public._notify_ops(p_title text, p_body text, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'net', 'pg_temp'
as $$
declare
    v_messages jsonb;
begin
    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', p_title,
               'body', p_body,
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('order_id', p_order_id)))
      into v_messages
      from public.push_tokens t
      join public.profiles p on p.id = t.profile_id
     where p.role = 'ops'
       and t.token like 'Expo%';
    if v_messages is null then return; end if;

    perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := v_messages,
        timeout_milliseconds := 5000
    );
exception
    when others then null;
end $$;

create or replace function public._ops_push_order_placed()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
    if new.status <> 'placed' then return null; end if;
    perform public._notify_ops(
        'أوردر جديد #' || new.code,
        public._ops_tg_order_kind(new.kind) || ' · ' || (new.total_cents / 100) || ' جنيه',
        new.id);
    return null;
end $$;

create or replace function public._ops_push_order_cancelled()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
    if new.status is not distinct from old.status or new.status <> 'cancelled' then return null; end if;
    perform public._notify_ops('أوردر #' || new.code || ' اتلغى', 'الحساب كان ' || (new.total_cents / 100) || ' جنيه', new.id);
    return null;
end $$;

drop trigger if exists orders_ops_push_placed on public.orders;
create trigger orders_ops_push_placed
    after insert on public.orders
    for each row execute function public._ops_push_order_placed();

drop trigger if exists orders_ops_push_cancelled on public.orders;
create trigger orders_ops_push_cancelled
    after update of status on public.orders
    for each row execute function public._ops_push_order_cancelled();
