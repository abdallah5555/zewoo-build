-- 0252: نبض الأخطاء يقول على أي نسخة حصل كل خطأ.
--
-- قبل كده الـgroups كانت بترجّع (screen, message, os, n, signed_in) — من غير
-- النسخة. فالتنبيه بيقول «فيه ٧ أخطاء» من غير ما تعرف إذا كانت من نسخة قديمة
-- اتعالجت ولا من النسخة اللي نزلت دلوقتي. app_version موجود في الجدول من
-- الأول، كان بس مش خارج في النبض.

create or replace function public.error_pulse_detail(p_since timestamptz default (now() - interval '15 minutes'))
returns table (err_count bigint, newest timestamptz, groups jsonb)
language sql
security definer
set search_path to 'public'
as $function$
  select count(*)::bigint,
         max(created_at),
         (
           select jsonb_agg(g order by g.n desc)
           from (
             select e.screen,
                    left(e.message, 80) as message,
                    e.os,
                    e.app_version,
                    e.runtime_version,
                    count(*)::int as n,
                    count(e.profile_id)::int as signed_in
               from public.app_errors e
              where e.created_at > p_since
              group by 1, 2, 3, 4, 5
              order by count(*) desc
              limit 5
           ) g
         )
    from public.app_errors
   where created_at > p_since;
$function$;
