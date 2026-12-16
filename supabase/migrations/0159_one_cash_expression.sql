-- 0159: تعبير واحد للفلوس، واستثناء الوقفات المستردة في كل مسارات الدفع
--
-- كان فيه نفس الحساب مكتوب في تلات أماكن (كاش في الإيد): دالة المندوب، واللوحة،
-- والتسوية. وأي واحد فيهم يتغيّر لوحده يبقى رقمين لنفس الحاجة. بقى فيه دالتين
-- داخليتين بس، وكل اللي بيقرا بيمر عليهم.
-- وكمان: الوقفة اللي فلوسها اترجّعت للمندوب ما تتحسبش "مستحق له" وما تتدفعش
-- تاني في التعويض أو التسوية.

create or replace function public._courier_cash_cents(
    p_profile_id uuid default null, p_finished_only boolean default false)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(case when l.kind = 'courier_paid_shop' then l.amount_cents
                             when l.kind = 'courier_collected_customer' then -l.amount_cents
                             else 0 end), 0)::integer
      from public.cash_ledger l
     where l.status = 'open'
       and not l.platform_borne
       and (p_profile_id is null or l.courier_id = p_profile_id)
       and (not p_finished_only
            or l.order_id is null
            or exists (select 1 from public.orders o
                        where o.id = l.order_id
                          and o.status in ('delivered', 'cancelled', 'failed')))
$function$;

create or replace function public._courier_owed_cents(
    p_profile_id uuid default null, p_finished_only boolean default false)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(l.amount_cents), 0)::integer
      from public.cash_ledger l
     where l.status = 'open'
       and l.platform_borne
       and (p_profile_id is null or l.courier_id = p_profile_id)
       and (not p_finished_only
            or l.order_id is null
            or exists (select 1 from public.orders o
                        where o.id = l.order_id
                          and o.status in ('delivered', 'cancelled', 'failed')))
       -- فلوس اترجّعت للمندوب مش مستحقة له تاني.
       and not exists (select 1 from public.order_shops os
                        where os.id = l.order_shop_id
                          and (os.refund_returned_at is not null or os.payment_status = 'refunded'))
$function$;

revoke all on function public._courier_cash_cents(uuid, boolean) from public, anon, authenticated;
revoke all on function public._courier_owed_cents(uuid, boolean) from public, anon, authenticated;

create or replace function public.courier_open_cash_cents(p_profile_id uuid)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
    select public._courier_cash_cents(p_profile_id, false)
$function$;

create or replace function public.owed_to_couriers_cents()
returns integer language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
    select public._courier_owed_cents(null, false)
$function$;

-- التعويض: بس السطور المدفوعة على أوردر ملغي، ومن غير المستردة.
create or replace function public.courier_cancelled_debt_cents(p_profile_id uuid)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(sum(l.amount_cents), 0)::integer
      from public.cash_ledger l
      join public.orders o on o.id = l.order_id
     where l.courier_id = p_profile_id
       and l.status = 'open'
       and l.kind = 'courier_paid_shop'
       and o.status in ('cancelled', 'failed')
       and not exists (select 1 from public.order_shops os
                        where os.id = l.order_shop_id
                          and (os.refund_returned_at is not null or os.payment_status = 'refunded'))
$function$;

create or replace function public.ops_settle_courier_cash(p_courier_id uuid)
returns bigint
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_cash bigint;
    v_owed bigint;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    v_cash := public._courier_cash_cents(p_courier_id, true);
    v_owed := public._courier_owed_cents(p_courier_id, true);

    update public.cash_ledger l
       set status = 'settled', settled_at = now(), settled_by = auth.uid()
     where l.courier_id = p_courier_id
       and l.status = 'open'
       and (l.order_id is null or exists (
             select 1 from public.orders o
              where o.id = l.order_id
                and o.status in ('delivered', 'cancelled', 'failed')))
       -- المستردة المعلّمة platform_borne تتساب مفتوحة لحد ما حد يبص عليها،
       -- عشان ما ندفعهاش مرتين.
       and not (l.platform_borne and exists (
             select 1 from public.order_shops os
              where os.id = l.order_shop_id
                and (os.refund_returned_at is not null or os.payment_status = 'refunded')));

    return v_cash - v_owed;
end $function$;
