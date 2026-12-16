-- 0157: الفلوس المستحقة للسواقين تظهر في ملخص الليل، وبنفس رقم اللوحة
--
-- الرقم بقى في دالة واحدة (owed_to_couriers_cents) واللوحة والملخص بيقروا منها
-- الاتنين. والسطر في الملخص بيظهر بس لما يكون فيه فلوس فعلاً، ومكتوب كشغل
-- مستني مش كإحصائية.

create or replace function public.owed_to_couriers_cents()
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(amount_cents), 0)::integer
      from public.cash_ledger
     where status = 'open' and platform_borne
$function$;

revoke all on function public.owed_to_couriers_cents() from public, anon;
grant execute on function public.owed_to_couriers_cents() to authenticated;

CREATE OR REPLACE FUNCTION public.ops_board()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_today timestamptz := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    perform public.dispatch_sweep(4);

    return jsonb_build_object(
        'counts', jsonb_build_object(
            'placed',      (select count(*) from public.orders
                             where status = 'placed' and courier_id is null),
            'confirmed',   (select count(*) from public.orders
                             where status = 'confirmed' and courier_id is null),
            'ready',       (select count(*) from public.orders
                             where status = 'ready' and courier_id is null),
            'on_the_road', (select count(*) from public.orders
                             where courier_id is not null
                               and status not in ('delivered', 'cancelled', 'failed')),
            'needs_help',  (select count(*) from public.orders
                             where needs_help and status not in ('delivered', 'cancelled', 'failed')),
            'delivered_today', (select count(*) from public.orders
                                 where status = 'delivered' and delivered_at >= v_today)),
        'money', jsonb_build_object(
            -- الكاش اللي في إيد السواقين فعلاً. الصفوف اللي على حساب المنصة
            -- (platform_borne) مش في إيد حد، فما تتجمعش هنا.
            'cash_in_hand_cents', (select coalesce(sum(case when kind = 'courier_paid_shop' then amount_cents
                                                            when kind = 'courier_collected_customer' then -amount_cents
                                                            else 0 end), 0)
                                    from public.cash_ledger where status = 'open' and not platform_borne),
            -- فلوس لسه في رقبة المنصة للسواقين ومحتاجة تتصرف.
            'owed_to_couriers_cents', public.owed_to_couriers_cents(),
            'earnings_today_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                      where kind = 'courier_delivery_earning' and created_at >= v_today)),
        'ready', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_id', o.id,
                       'code', o.code,
                       'shops_count', o.shops_count,
                       'delivery_fee_cents', o.delivery_fee_cents,
                       'total_cents', o.total_cents,
                       'payment_mode', o.payment_mode,
                       'dropoff_address', o.delivery_address_text,
                       'dropoff_zone', (select z.name from public.zones z where z.id = o.zone_id),
                       'dropoff_map_url', case
                           when o.delivery_lat is not null and o.delivery_lng is not null
                           then 'https://www.google.com/maps/search/?api=1&query='
                                || o.delivery_lat::text || ',' || o.delivery_lng::text
                           else null end,
                       'needs_help', o.needs_help,
                       'waiting_minutes', greatest(0, floor(extract(epoch from (now() - o.ready_at)) / 60)::int))
                   order by o.needs_help desc, o.ready_at)
              from public.orders o
             where o.status = 'ready' and o.courier_id is null), '[]'::jsonb),
        'on_the_road', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'order_id', o.id,
                       'code', o.code,
                       'status', o.status,
                       'shops_count', o.shops_count,
                       'delivery_fee_cents', o.delivery_fee_cents,
                       'dropoff_address', o.delivery_address_text,
                       'dropoff_zone', (select z.name from public.zones z where z.id = o.zone_id),
                       'dropoff_map_url', case
                           when o.delivery_lat is not null and o.delivery_lng is not null
                           then 'https://www.google.com/maps/search/?api=1&query='
                                || o.delivery_lat::text || ',' || o.delivery_lng::text
                           else null end,
                       'courier_name', (select p.full_name from public.profiles p where p.id = o.courier_id),
                       'needs_help', o.needs_help)
                   order by o.assigned_at desc nulls last)
              from public.orders o
             where o.courier_id is not null
               and o.status not in ('delivered', 'cancelled', 'failed')), '[]'::jsonb),
        'couriers', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'profile_id', c.profile_id,
                       'name', coalesce(p.full_name, p.role),
                       'is_available', c.is_available,
                       'active_stops', public.courier_active_stops(c.profile_id),
                       'capacity_stops', public.courier_capacity_stops(c.profile_id),
                       'cash_in_hand_cents', public.courier_open_cash_cents(c.profile_id),
                       'rating_avg', c.rating_avg,
                       'deliveries_today', (select count(*) from public.orders o
                                             where o.courier_id = c.profile_id
                                               and o.status = 'delivered'
                                               and o.delivered_at >= v_today))
                   order by c.is_available desc, c.profile_id)
              from public.couriers c
              join public.profiles p on p.id = c.profile_id), '[]'::jsonb),
        'shops', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'shop_id', s.id,
                       'name', s.name,
                       'is_open', s.is_open,
                       'waiting_orders', (select count(*) from public.order_shops os
                                           where os.shop_id = s.id
                                             and os.status in ('pending', 'accepted', 'preparing')))
                   order by s.name)
              from public.shops s), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.send_daily_summary()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_hour  integer;
    v_day   date := (now() at time zone 'Africa/Cairo')::date;
    v_start timestamptz := v_day::timestamp at time zone 'Africa/Cairo';
    v_delivered integer; v_cancelled integer; v_open integer;
    v_cash integer; v_shops integer; v_couriers integer; v_auto integer;
    v_text text;
    v_owed integer;
    v_owed_line text := '';
begin
    select coalesce(daily_summary_hour, 21) into v_hour from public.app_settings where id;
    if extract(hour from (now() at time zone 'Africa/Cairo'))::int <> v_hour then
        return 0;
    end if;
    -- اليوم بيتحجز قبل ما الرسالة تتبعت، مش بعدها، عشان لو اتنين نادوا في نفس
    -- اللحظة ما يتبعتش مرتين.
    insert into public.daily_summary_sent (day) values (v_day) on conflict do nothing;
    if not found then
        return 0;
    end if;

    select
      count(*) filter (where status = 'delivered'),
      count(*) filter (where status in ('cancelled','failed')),
      count(*) filter (where status not in ('delivered','cancelled','failed')),
      coalesce(sum(total_cents) filter (where status = 'delivered'), 0),
      coalesce(sum(delivery_fee_cents) filter (where status = 'delivered'), 0)
    into v_delivered, v_cancelled, v_open, v_cash, v_couriers
    from public.orders where placed_at >= v_start;

    select coalesce(sum(os.subtotal_cents), 0) into v_shops
    from public.order_shops os
    join public.orders o on o.id = os.order_id
    where o.placed_at >= v_start and o.status = 'delivered';

    select count(*) into v_auto
    from public.orders o
    where o.placed_at >= v_start
      and o.status in ('cancelled','failed')
      and exists (select 1 from public.order_events e
                   where e.order_id = o.id and e.note = 'auto_cancelled_no_courier');

    -- نفس التعبير اللي اللوحة بتقراه، عشان الرقمين ما يختلفوش أبداً.
    v_owed := public.owed_to_couriers_cents();
    if v_owed > 0 then
        v_owed_line := E'\n· ' || (v_owed / 100) || ' جنيه مستحقين للسواقين ولسه ما اتصرفوش';
    end if;

    if v_delivered = 0 and v_cancelled = 0 and v_open = 0 then
        v_text := 'مفيش حاجة اتحركت النهاردة (' || to_char(v_day,'FMDD') || '): صفر أوردر وصفر جنيه.'
                  || case when v_owed_line = '' then '' else E'\n\nمحتاج نظرة:' || v_owed_line end;
    else
        v_text :=
          '📊 ملخص ' || to_char(v_day,'FMDD') || ' ' ||
          (case extract(month from v_day)::int
            when 1 then 'يناير' when 2 then 'فبراير' when 3 then 'مارس' when 4 then 'أبريل'
            when 5 then 'مايو' when 6 then 'يونيو' when 7 then 'يوليو' when 8 then 'أغسطس'
            when 9 then 'سبتمبر' when 10 then 'أكتوبر' when 11 then 'نوفمبر' else 'ديسمبر' end) ||
          E'\n\nالأوردرات: ' || v_delivered || ' اتسلّموا · ' || v_cancelled || ' اتلغوا · ' || v_open || ' لسه مفتوحين' ||
          E'\nالفلوس: ' || (v_cash/100) || ' جنيه اتحركوا' ||
          E'\n· المحلات خدت ' || (v_shops/100) || ' جنيه' ||
          E'\n· المندوبين خدوا ' || (v_couriers/100) || ' جنيه' ||
          E'\n\nمحتاج نظرة:' ||
          E'\n· ' || case when v_auto = 0 then 'مفيش أوردر اتلغى لوحده'
                       else v_auto || ' أوردر اتلغى لوحده لأن مفيش مندوب استلمه' end ||
          E'\n· ' || case when v_open = 0 then 'مفيش أوردر مستني مندوب دلوقتي'
                       else v_open || ' أوردر لسه مفتوح دلوقتي' end ||
          v_owed_line;
    end if;

    perform public._ops_tg_enqueue(v_text);
    return 1;
end $function$;
