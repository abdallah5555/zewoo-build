-- 0273 — الأوردر اللي المحل ما ردش عليه: إلغاء تلقائي بعد ١٥ دقيقة.
--
-- العيب اللي كشفه QA: ٤ أوردرات قعدوا على «مستني المحل» ١٨ ساعة. النظام كان
-- عنده تنبيه بس (_order_age_reminders) ومفيش أي حاجة بتقفل الأوردر، فالطلب
-- بيضيع في الهاوية والعميل ما بيتبلّغش.
--
-- القرار: ٥ دقايق بلا رد -> تنبيه تاني للمحل (شغل _order_age_reminders(5) من
-- الكرون، مش محتاج كود جديد). ١٥ دقيقة بلا رد -> إلغاء تلقائي.
--
-- حدود مقصودة:
--   * الأوردرات الأقدم من ٦ ساعات مش بتتلغي أوتوماتيك: داتا قديمة محتاجة قرار
--     إنسان، ومش هنمسح دليل. (الـ٤ اللي قاعدين دول أقدم من كده.)
--   * الإلغاء بيمشي على _system_cancel_order الموجودة، مش نسخة تانية منها.
--   * الفلوس: الأوردرات دي cash و_refund_shop_payment بترجع فورًا لو الدفع مش
--     wallet — مفيش أي حركة فلوس في الحالة دي.
--   * الرسالة اللي العميل بيقراها بتتحط في cancel_reason بالعربي.
create or replace function public.order_shop_timeout(p_minutes integer default 15)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_id uuid;
  v_n integer := 0;
begin
  for v_id in
    select o.id
      from public.orders o
     where o.status = 'placed'
       and o.closed_at is null
       and o.created_at < now() - make_interval(mins => greatest(coalesce(p_minutes, 15), 1))
       and o.created_at > now() - interval '6 hours'
     order by o.created_at
     limit 50
  loop
    perform public._system_cancel_order(
      v_id,
      'المحل ما ردش على الأوردر، فاتلغى. محصلش أي دفع، وتقدر تطلبه تاني بضغطة.');
    update public.orders
       set cancel_reason = 'المحل ما ردش على الأوردر، فاتلغى. محصلش أي دفع، وتقدر تطلبه تاني بضغطة.'
     where id = v_id
       and (cancel_reason is null or cancel_reason = '');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.order_shop_timeout(integer) from public, anon, authenticated;

select cron.schedule('order-shop-timeout', '* * * * *', 'select public.order_shop_timeout(15)');
select cron.schedule('order-age-reminders', '*/5 * * * *', 'select public._order_age_reminders(5)');
