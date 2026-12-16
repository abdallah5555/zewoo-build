-- 0109_daily_summary.sql  (for the other agent; I did not apply it)
-- One Telegram message a day to the owner, in Arabic, from real data.

alter table public.app_settings
  add column if not exists daily_summary_hour integer not null default 21;

create table if not exists public.daily_summary_sent (
  day date primary key,
  sent_at timestamptz not null default now()
);
alter table public.daily_summary_sent enable row level security;
revoke all on public.daily_summary_sent from public, anon, authenticated;

create or replace function public.send_daily_summary()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_hour  integer;
    v_day   date := (now() at time zone 'Africa/Cairo')::date;
    v_start timestamptz := v_day::timestamp at time zone 'Africa/Cairo';
    v_delivered integer; v_cancelled integer; v_open integer;
    v_cash integer; v_shops integer; v_couriers integer; v_auto integer;
    v_text text;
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

    if v_delivered = 0 and v_cancelled = 0 and v_open = 0 then
        v_text := 'مفيش حاجة اتحركت النهاردة (' || to_char(v_day,'FMDD') || '): صفر أوردر وصفر جنيه.';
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
                       else v_open || ' أوردر لسه مفتوح دلوقتي' end;
    end if;

    perform public._ops_tg_enqueue(v_text);
    return 1;
end $$;

revoke all on function public.send_daily_summary() from public, anon, authenticated;

select cron.unschedule('daily-summary')
 where exists (select 1 from cron.job where jobname = 'daily-summary');

select cron.schedule('daily-summary', '*/10 * * * *', $$select public.send_daily_summary()$$);
