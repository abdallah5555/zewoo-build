-- 0136: حارس على إنشاء الأوردرات — يمنع البيرست والتكرار السريع
-- ليه: ٢٢٦ أوردر اتكتبوا في ليلتين بسكريبت. التوكن لوحده مش كفاية لو السكريبت
-- بيولّد توكن جديد كل مرة، والحارس ده على مستوى الجدول فبيغطي place_order
-- وplace_buy_for_me وplace_parcel والواتساب مرة واحدة، ومحتاجش تغيير في التطبيق.

create index if not exists orders_customer_created_idx
  on public.orders (customer_id, created_at desc);

create or replace function public.orders_rate_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_burst integer;
  v_sustained integer;
begin
  if new.customer_id is null then
    return new;
  end if;

  -- قفل على العميل نفسه: طلبين في نفس اللحظة بيستنوا ورا بعض، مش بيعدّوا الاتنين
  perform pg_advisory_xact_lock(hashtext('order_rate:' || new.customer_id::text)::bigint);

  select count(*) into v_burst
    from public.orders
   where customer_id = new.customer_id
     and created_at > now() - interval '5 seconds';

  if v_burst >= 1 then
    raise exception 'ORDER_ALREADY_PLACED';
  end if;

  select count(*) into v_sustained
    from public.orders
   where customer_id = new.customer_id
     and created_at > now() - interval '10 minutes';

  if v_sustained >= 6 then
    raise exception 'ORDER_RATE_LIMITED';
  end if;

  return new;
end;
$$;

drop trigger if exists orders_rate_guard on public.orders;
create trigger orders_rate_guard
  before insert on public.orders
  for each row execute function public.orders_rate_guard();
