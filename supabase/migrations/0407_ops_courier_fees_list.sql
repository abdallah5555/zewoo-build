-- 0407: الأوبس كانت بتقدر **تسجّل** دفع مصاريف المندوب
-- (`ops_record_courier_fee_payment`) من غير ما تشوف مين عليه كام. الدالة دي
-- بترجّع قايمة المناديب اللي عليهم مستحق أو الموقوفين، بنفس أرقام
-- `_courier_fee_figures` — مفيش حساب جديد هنا، تجميع وقراية بس.
--
-- مفيش قايمة مناديب كاملة عن قصد: اللي عليه صفر مش محتاج يبان في شاشة تحصيل.

create or replace function public.ops_courier_fees()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role text;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;

    return coalesce((
        select jsonb_agg(row_json order by due_cents desc)
          from (
            select jsonb_build_object(
                       'profile_id', c.profile_id,
                       'name', p.full_name,
                       'phone', p.phone,
                       'is_test', p.is_test,
                       'due_cents', (f ->> 'remaining_due_cents')::integer,
                       'accrued_cents', (f ->> 'fees_accrued_cents')::integer,
                       'paid_cents', (f ->> 'fees_paid_cents')::integer,
                       'gifts_cents', (f ->> 'gifts_cents')::integer,
                       'blocked', coalesce(c.fee_blocked, false),
                       'blocked_at', c.fee_blocked_at
                   ) as row_json,
                   (f ->> 'remaining_due_cents')::integer as due_cents
              from public.couriers c
              join public.profiles p on p.id = c.profile_id
              cross join lateral public._courier_fee_figures(c.profile_id) f
             where (f ->> 'remaining_due_cents')::integer > 0
                or coalesce(c.fee_blocked, false)
             order by 2 desc
             limit 200
          ) rows
    ), '[]'::jsonb);
end $function$;

revoke all on function public.ops_courier_fees() from public, anon;
grant execute on function public.ops_courier_fees() to authenticated;
