-- 0144: courier_recent_closed بتقول كمان الأجر اللي اتسجل للمندوب
--
-- ليه: الكارت بيقول «مش داخل في أرباح النهاردة» لكل أوردر ملغي، وده كذب في
-- حالة الأوردر اللي اتلغى بعد الاستلام: المنصة بتسجل له أجره، والرئيسية بتوري
-- إنه مستحق له، فأرباحي بتناقضها. الحقل الجديد earning_cents بياخد مجموع
-- صفوف courier_delivery_earning بتاعته على الأوردر ده، وصفر لو مفيش.
-- التوقيع وشكل الإرجاع باقي زي ما هو، حقل واحد اتزاد.

create or replace function public.courier_recent_closed()
returns jsonb language sql stable security definer set search_path to 'public','pg_temp' as $function$
    select to_jsonb(t) from (
        select o.id, o.code, o.status, o.cancel_reason, o.updated_at,
               coalesce((select sum(l.amount_cents)
                           from public.cash_ledger l
                          where l.order_id = o.id
                            and l.courier_id = auth.uid()
                            and l.kind = 'courier_delivery_earning'), 0) as earning_cents
          from public.orders o
         where coalesce(o.last_courier_id, o.courier_id) = auth.uid()
           and o.status in ('cancelled','failed')
           and o.updated_at > now() - interval '6 hours'
         order by o.updated_at desc
         limit 1
    ) t;
$function$;
revoke all on function public.courier_recent_closed() from public;
grant execute on function public.courier_recent_closed() to authenticated;
