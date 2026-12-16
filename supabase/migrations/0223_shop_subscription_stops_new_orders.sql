-- 0223: الاشتراك المنتهي بيوقف المحل عن استقبال طلبات جديدة، ومش بيمس أوردر
-- متقبول.
--
-- القرار التاسع، وكلامه: «يقف لحد ميجدد». الوقوف على الباب بس: أي أوردر
-- المحل وافق عليه قبل كده بيكمل زي ما هو، وده نفس درس القرار التالت — الحارس
-- على الإدخال، مش على اللي شغال.
--
-- الشرط بيتحط في نفس حارس ٠٢١٧ اللي بيقفل المحل بره مواعيده، عشان أي مسار
-- بيعمل أوردر يعدي من هنا، ومحل من غير صف اشتراك ما بيتقفلش (مفيش اشتراك
-- يتكلم عنه).

create or replace function public._shop_hours_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
    if new.shop_id is null then
        return new;
    end if;

    -- اشتراك منتهي أو موقوف: مفيش طلبات جديدة لحد التجديد.
    if exists (select 1
                 from public.shop_subscriptions ss
                where ss.shop_id = new.shop_id
                  and (ss.is_active = false or ss.expires_at < v_today)) then
        raise exception 'SHOP_SUBSCRIPTION_EXPIRED';
    end if;

    if not public._shop_open_now(new.shop_id) then
        raise exception 'SHOP_CLOSED_NOW';
    end if;

    return new;
end $function$;

revoke all on function public._shop_hours_guard() from public;

-- اللي الشاشة بتقراه عشان تقول للمحل هو واقف ليه.
create or replace function public.shop_subscription_state(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_row public.shop_subscriptions;
    v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if not exists (select 1 from public.shop_members sm
                    where sm.shop_id = p_shop_id and sm.profile_id = auth.uid())
       and not public.is_ops() then
        raise exception 'NOT_A_SHOP_MEMBER';
    end if;

    select * into v_row from public.shop_subscriptions where shop_id = p_shop_id;
    if not found then
        return jsonb_build_object('has_subscription', false, 'stops_new_orders', false);
    end if;

    return jsonb_build_object(
        'has_subscription',   true,
        'is_active',          v_row.is_active,
        'expires_at',         v_row.expires_at,
        'days_left',          (v_row.expires_at - v_today),
        'stops_new_orders',   (not v_row.is_active or v_row.expires_at < v_today));
end $function$;

revoke all on function public.shop_subscription_state(uuid) from public;
revoke all on function public.shop_subscription_state(uuid) from anon;
grant execute on function public.shop_subscription_state(uuid) to authenticated;
