-- 0282: كاشف «عميل تجريبي × محل حقيقي».
-- ٤٨ أوردر عدّوا في ٥ أيام ومحدش شافهم، لأن مفيش أي حاجة كانت بتسأل السؤال ده.
-- الحاجز (0279) بيمنع الجديد؛ الجدول ده بيكشف لو الحاجز اتكسر أو لو الأوردر
-- جاي من مسار تاني (واتساب، أوبس، استيراد).

create table if not exists public.test_scope_incidents (
  id bigserial primary key,
  order_id uuid not null,
  code text,
  order_status text,
  customer_id uuid,
  customer_phone text,
  customer_is_test boolean,
  shop_id uuid,
  shop_name text,
  shop_is_test boolean,
  order_created_at timestamptz,
  detected_at timestamptz not null default now(),
  reported_at timestamptz,
  unique (order_id, shop_id)
);

create or replace function public.scan_test_scope()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_new integer := 0;
begin
  with rows as (
    select o.id as order_id, o.code, o.status as order_status,
           o.customer_id, cp.phone as customer_phone, cp.is_test as customer_is_test,
           s.id as shop_id, s.name as shop_name, s.is_test as shop_is_test,
           o.created_at as order_created_at
      from public.orders o
      join public.profiles cp on cp.id = o.customer_id
      join public.order_shops os on os.order_id = o.id
      join public.shops s on s.id = os.shop_id
     where cp.is_test is distinct from s.is_test
  ), ins as (
    insert into public.test_scope_incidents
      (order_id, code, order_status, customer_id, customer_phone, customer_is_test,
       shop_id, shop_name, shop_is_test, order_created_at)
    select order_id, code, order_status, customer_id, customer_phone, customer_is_test,
           shop_id, shop_name, shop_is_test, order_created_at
      from rows
    on conflict (order_id, shop_id) do nothing
    returning 1
  )
  select count(*) into v_new from ins;
  return v_new;
end $function$;

revoke all on function public.scan_test_scope() from public, anon, authenticated;
grant execute on function public.scan_test_scope() to service_role;

-- بذرة أولى: كل اللي حصل لحد دلوقتي (معلّم كـ«اتبلّغ عنه» عشان التنبيه
-- الجاي ما يزعجش بقايمة قديمة — التفاصيل اتبعتت لـmain في التقرير).
select public.scan_test_scope();
update public.test_scope_incidents set reported_at = now() where reported_at is null;
