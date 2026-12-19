-- 0365: نصيب الموزّع من نصيبنا، مش من الأوردر (قرار عبدالله، جاي من main).
--
-- نصيبنا على الأوردر = ١٠٪ من مشوار المندوب (captain_commission_bps)
--                    + ١٠٪ من سعر الأكل في «البيتي» بس (home_food_commission_bps)
-- والموزّع بياخد نسبته من الرقم ده، مش من إجمالي الأوردر.
-- قبل ١ مارس نصيبنا صفر (wallet_is_open() = false) → مستحق الموزّع صفر.
--
-- كمان: الكود بيتولّد من الاسم + رقمين، والأوبس يقدر يغيّره؛
-- و«تم الدفع» مسقوف بالمستحق.

create or replace function public.platform_share_cents(p_order_id uuid)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select case
             when not public.wallet_is_open() then 0
             else coalesce(round(o.delivery_fee_cents * s.captain_commission_bps / 10000.0), 0)::integer
                  + case when o.kind = 'home_food'
                         then coalesce(round(o.basket_total_cents * s.home_food_commission_bps / 10000.0), 0)::integer
                         else 0 end
           end
      from public.orders o
      cross join public.app_settings s
     where o.id = p_order_id
$function$;

create or replace function public.distributor_earnings(p_distributor_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_dist   public.distributors;
    v_orders integer := 0;
    v_people integer := 0;
    v_share  integer := 0;
    v_paid   integer := 0;
begin
    select * into v_dist from public.distributors where id = p_distributor_id;
    if not found then raise exception 'NO_DISTRIBUTOR'; end if;

    select count(*) into v_people from public.profiles where distributor_id = p_distributor_id;

    -- نصيبنا من الأوردرات اللي اتسلّمت، ثم نسبة الموزّع منه.
    select coalesce(sum(public.platform_share_cents(o.id)), 0)::integer
      into v_share
      from public.orders o
      join public.profiles p on p.id = o.customer_id
     where p.distributor_id = p_distributor_id
       and o.status = 'delivered';

    v_orders := round(v_share * v_dist.order_share_bps / 10000.0)::integer;

    select coalesce(sum(amount_cents), 0)::integer
      into v_paid
      from public.distributor_payouts
     where distributor_id = p_distributor_id;

    return jsonb_build_object(
        'distributor_id', p_distributor_id,
        'code', v_dist.code,
        'people', v_people,
        'platform_share_cents', v_share,
        'orders_share_cents', v_orders,
        'subscription_share_cents', 0,
        'earned_cents', v_orders,
        'paid_cents', v_paid,
        'due_cents', greatest(v_orders - v_paid, 0),
        'total_cents', v_orders,
        'payable', public.wallet_is_open(),
        'note', case when public.wallet_is_open() then null else 'يبدأ ١ مارس' end);
end $function$;

/** تسجيل دفع: ممنوع يتعدى المستحق. الجزئي مسموح. */
create or replace function public.ops_mark_distributor_paid(p_distributor_id uuid, p_amount_cents integer, p_note text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role text;
    v_due  integer;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;
    if not public.wallet_is_open() then raise exception 'PAYOUTS_LOCKED_UNTIL_MARCH'; end if;
    if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'BAD_AMOUNT'; end if;

    v_due := (public.distributor_earnings(p_distributor_id) ->> 'due_cents')::integer;
    if p_amount_cents > v_due then
        raise exception 'AMOUNT_OVER_DUE: المبلغ أكبر من المستحق (المستحق % جنيه)', v_due / 100;
    end if;

    insert into public.distributor_payouts (distributor_id, amount_cents, note, paid_by)
    values (p_distributor_id, p_amount_cents, nullif(btrim(coalesce(p_note, '')), ''), auth.uid());

    return jsonb_build_object('ok', true, 'amount_cents', p_amount_cents, 'due_after_cents', v_due - p_amount_cents);
end $function$;

/** اسم الموزّع من كوده — للتسجيل بس، بيرجع الاسم ومش بيرجّع أي حاجة تانية. */
create or replace function public.distributor_name_by_code(p_code text)
returns text
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select coalesce(nullif(btrim(d.display_name), ''), 'موزّع زيو')
      from public.distributors d
     where d.code = upper(nullif(btrim(coalesce(p_code, '')), ''))
       and d.is_active
$function$;

grant execute on function public.distributor_name_by_code(text) to anon, authenticated;

/** إنشاء موزّع: الكود بيتولّد من الاسم + رقمين لو الأوبس ماكتبهوش. */
create or replace function public.ops_create_distributor(p_profile_id uuid, p_code text default null, p_display_name text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role  text;
    v_dist  public.distributors;
    v_name  text := nullif(btrim(coalesce(p_display_name, '')), '');
    v_code  text := upper(nullif(btrim(coalesce(p_code, '')), ''));
    v_base  text;
    v_try   integer := 0;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;

    if v_code is null then
        if v_name is null then raise exception 'NEED_NAME_OR_CODE'; end if;
        -- حروف لاتينية من الاسم؛ لو الاسم عربي بحت يبقى DIST.
        v_base := upper(regexp_replace(v_name, '[^A-Za-z0-9]', '', 'g'));
        if v_base is null or length(v_base) < 3 then v_base := 'DIST'; end if;
        v_base := substr(v_base, 1, 6);
        loop
            v_try := v_try + 1;
            v_code := v_base || lpad((10 + floor(random() * 90))::integer::text, 2, '0');
            exit when not exists (select 1 from public.distributors where code = v_code);
            if v_try > 40 then raise exception 'CODE_GEN_FAILED'; end if;
        end loop;
    end if;

    if v_code !~ '^[A-Z0-9]{4,12}$' then raise exception 'BAD_CODE'; end if;
    if v_code = 'ZEWOO' then raise exception 'RESERVED_CODE'; end if;
    if exists (select 1 from public.distributors where code = v_code) then raise exception 'CODE_TAKEN'; end if;

    insert into public.distributors (profile_id, code, display_name, created_by)
    values (p_profile_id, v_code, v_name, auth.uid())
    returning * into v_dist;

    return jsonb_build_object('ok', true, 'distributor_id', v_dist.id, 'code', v_dist.code);
end $function$;

/** تعديل موزّع: الاسم والنسبتين والكود والحالة — لكل واحد لوحده. */
create or replace function public.ops_update_distributor(
    p_distributor_id uuid,
    p_display_name text default null,
    p_code text default null,
    p_order_share_bps integer default null,
    p_subscription_share_bps integer default null,
    p_is_active boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role text;
    v_dist public.distributors;
    v_code text;
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;

    select * into v_dist from public.distributors where id = p_distributor_id;
    if not found then raise exception 'NO_DISTRIBUTOR'; end if;

    if p_code is not null then
        v_code := upper(btrim(p_code));
        if v_code !~ '^[A-Z0-9]{4,12}$' then raise exception 'BAD_CODE'; end if;
        if v_code = 'ZEWOO' then raise exception 'RESERVED_CODE'; end if;
        if exists (select 1 from public.distributors where code = v_code and id <> p_distributor_id) then
            raise exception 'CODE_TAKEN';
        end if;
    end if;

    if p_order_share_bps is not null and (p_order_share_bps < 0 or p_order_share_bps > 10000) then
        raise exception 'BAD_SHARE';
    end if;
    if p_subscription_share_bps is not null and (p_subscription_share_bps < 0 or p_subscription_share_bps > 10000) then
        raise exception 'BAD_SHARE';
    end if;

    update public.distributors
       set display_name           = coalesce(nullif(btrim(coalesce(p_display_name, '')), ''), display_name),
           code                   = coalesce(v_code, code),
           order_share_bps        = coalesce(p_order_share_bps, order_share_bps),
           subscription_share_bps = coalesce(p_subscription_share_bps, subscription_share_bps),
           is_active              = coalesce(p_is_active, is_active)
     where id = p_distributor_id
     returning * into v_dist;

    return jsonb_build_object('ok', true, 'distributor_id', v_dist.id, 'code', v_dist.code,
                              'order_share_bps', v_dist.order_share_bps,
                              'subscription_share_bps', v_dist.subscription_share_bps,
                              'is_active', v_dist.is_active);
end $function$;

/** فريق الموزّع وصلاحيات المساعدين — بيقراها الموزّع نفسه والأوبس. */
create or replace function public.distributor_team_list(p_distributor_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid  uuid := auth.uid();
    v_dist uuid := p_distributor_id;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;
    if v_dist is null then
        select id into v_dist from public.distributors where profile_id = v_uid;
    end if;
    if v_dist is null then raise exception 'NO_DISTRIBUTOR'; end if;
    if not (public.is_ops() or exists (select 1 from public.distributors d where d.id = v_dist and d.profile_id = v_uid)) then
        raise exception 'NOT_ALLOWED';
    end if;

    return coalesce((
        select jsonb_agg(jsonb_build_object(
                   'profile_id', t.profile_id,
                   'name', p.full_name,
                   'phone', p.phone,
                   'is_assistant', t.is_assistant,
                   'can_view_shops', t.can_view_shops,
                   'can_approve_shops', t.can_approve_shops,
                   'can_view_couriers', t.can_view_couriers,
                   'can_view_orders', t.can_view_orders,
                   'can_view_money', t.can_view_money) order by t.created_at)
          from public.distributor_team t
          left join public.profiles p on p.id = t.profile_id
         where t.distributor_id = v_dist), '[]'::jsonb);
end $function$;

/** صلاحيات المساعد نفسه، عشان شاشته تعرف تعرض إيه. */
create or replace function public.distributor_my_flags()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid uuid := auth.uid();
    v_row public.distributor_team;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;
    select * into v_row from public.distributor_team where profile_id = v_uid;
    if not found then
        return jsonb_build_object('is_assistant', false,
                                  'can_view_shops', false, 'can_approve_shops', false,
                                  'can_view_couriers', false, 'can_view_orders', false,
                                  'can_view_money', false);
    end if;
    return jsonb_build_object(
        'is_assistant', v_row.is_assistant,
        'can_view_shops', v_row.can_view_shops,
        'can_approve_shops', v_row.can_approve_shops,
        'can_view_couriers', v_row.can_view_couriers,
        'can_view_orders', v_row.can_view_orders,
        'can_view_money', v_row.can_view_money,
        'distributor_id', v_row.distributor_id);
end $function$;
