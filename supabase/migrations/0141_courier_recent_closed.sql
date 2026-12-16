-- 0141: المندوب يشوف آخر أوردر اتلغى عليه
-- ليه: لما الأوردر بيتلغى والمندوب ماسكه، الـtrigger بيصفّر courier_id، فسياسة
-- القراءة على orders (اللي بتسمح للمندوب بأوردره) مبقتش شايفاه خالص. الدالة دي
-- بترجّع آخر أوردر ملغي/فاشل كان معاه في آخر ٦ ساعات، عشان التطبيق يقول له
-- إن اللي في إيده اتلغى. من غير صف = null، مش خطأ.

create or replace function public.courier_recent_closed()
returns jsonb language sql stable security definer set search_path to 'public','pg_temp' as $function$
    select to_jsonb(t) from (
        select o.id, o.code, o.status, o.cancel_reason, o.updated_at
          from public.orders o
         where o.courier_id = auth.uid()
           and o.status in ('cancelled','failed')
           and o.updated_at > now() - interval '6 hours'
         order by o.updated_at desc
         limit 1
    ) t;
$function$;
revoke all on function public.courier_recent_closed() from public;
grant execute on function public.courier_recent_closed() to authenticated;
