-- error_pulse بترجّع رقم وتاريخ بس، فالسؤال «١٩ حاجة حصلت» ما بيقولش أي حاجة
-- مفيدة. الدالة دي بترجّع نفس الرقم والتاريخ وزيادتهم أشهر خمس مجموعات
-- (شاشة + رسالة + سطح + عدد)، عشان التنبيه يقول إيه اللي وقع مش إن فيه حاجة وقعت.
-- الدالة القديمة ما اتلمستش: pulse.sh بيعتمد عليها.
create or replace function public.error_pulse_detail(p_since timestamptz default (now() - interval '15 minutes'))
returns table (err_count bigint, newest timestamptz, groups jsonb)
language sql
security definer
set search_path to 'public'
as $fn$
  select count(*)::bigint,
         max(created_at),
         (
           select jsonb_agg(g order by g.n desc)
           from (
             select e.screen,
                    left(e.message, 80) as message,
                    e.os,
                    count(*)::int as n,
                    count(e.profile_id)::int as signed_in
               from public.app_errors e
              where e.created_at > p_since
              group by 1, 2, 3
              order by count(*) desc
              limit 5
           ) g
         )
    from public.app_errors
   where created_at > p_since;
$fn$;

comment on function public.error_pulse_detail(timestamptz) is
  'نبضة الأخطاء: العدد وأحدث وقت وأشهر خمس مجموعات (شاشة/رسالة/سطح) عشان التنبيه يقول إيه اللي وقع.';
