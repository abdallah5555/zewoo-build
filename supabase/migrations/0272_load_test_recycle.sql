-- 0272 — تنضيف أوردرات اختبار الحمل بين الجلسات.
--
-- المشكلة: كل عميل بيسيب أوردره مفتوح (زي ما اتفقنا)، وبعد جلسة أو اتنين كل
-- العملاء عندهم أوردر مفتوح، فكل الردود بتبقى ORDER_ALREADY_PLACED والأرقام
-- تبقى حواجز مش حمل.
--
-- الحل: دالة بتلغي أوردرات الحمل المفتوحة، ومقفولة على أربع حدود:
--   * اللي بينادي لازم يكون حساب تجربة (is_test) وإلا استثناء.
--   * الأوردر لازم يكون بتاع عميل is_test.
--   * الـclient_token بيبدأ بـload- — السكربت بس هو اللي بيكتبه.
--   * الفلوس مش بتتحرك: كل الأوردرات دي cash، و_refund_shop_payment بترجع
--     على طول لو الدفع مش wallet (اتأكدت من جسمها).
-- مفيش أي تعديل على دالة موجودة، ولا على المال أو الليدجر — بتستخدم
-- _system_cancel_order اللي موجودة أصلًا.
create or replace function public.load_test_recycle(p_limit int default 200)
returns int
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_n int := 0;
begin
  if v_me is null
     or not exists (select 1 from public.profiles where id = v_me and is_test) then
    raise exception 'LOAD_TEST_ONLY';
  end if;

  for v_id in
    select o.id
      from public.orders o
      join public.profiles p on p.id = o.customer_id
     where p.is_test
       and o.client_token like 'load-%'
       and o.status not in ('delivered', 'cancelled', 'failed')
     order by o.created_at
     limit greatest(1, least(coalesce(p_limit, 200), 500))
  loop
    perform public._system_cancel_order(v_id, 'تنضيف اختبار الحمل');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.load_test_recycle(int) from public, anon;
grant execute on function public.load_test_recycle(int) to authenticated;
