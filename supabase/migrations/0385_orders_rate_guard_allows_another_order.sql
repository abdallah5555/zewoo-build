-- 0385 · حارس الـ٥ ثواني يمنع نفس المحاولة، مش أوردر تاني
--
-- القاعدة القديمة كانت بترفض أي أوردر تاني لنفس العميل في خلال ٥ ثواني، وده
-- كان بيمنع عميل عادي إنه يطلب من محلين ورا بعض، وبيرجّع له خطأ داخلي
-- (ORDER_ALREADY_PLACED) مالوش معنى بالنسباله.
--
-- الدوسة المزدوجة أصلًا متغطية: place_order بيرجّع نفس الأوردر لو نفس
-- client_token اتكرر. فاللي فاضل للحارس ده هو التوكن الناقص (نداء من بره
-- التطبيق) — وساعتها بنرجع للقاعدة القديمة كشبكة أمان.
create or replace function public.orders_rate_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_burst integer;
  v_sustained integer;
begin
  if new.customer_id is null then
    return new;
  end if;

  -- قفل على العميل نفسه: طلبين في نفس اللحظة بيستنوا ورا بعض، مش بيعدّوا الاتنين
  perform pg_advisory_xact_lock(hashtext('order_rate:' || new.customer_id::text)::bigint);

  -- نفس المحاولة (نفس التوكن) في خلال ٥ ثواني = دوسة مزدوجة، مش أوردر جديد.
  if new.client_token is not null then
    select count(*) into v_burst
      from public.orders
     where customer_id = new.customer_id
       and client_token = new.client_token
       and created_at > now() - interval '5 seconds';
  else
    -- من غير توكن: مفيش طريقة نعرف المحاولة دي جديدة ولا مكررة، فبنحتفظ
    -- بالحماية القديمة كاملة.
    select count(*) into v_burst
      from public.orders
     where customer_id = new.customer_id
       and created_at > now() - interval '5 seconds';
  end if;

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
$function$;
