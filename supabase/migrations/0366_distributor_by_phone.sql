-- 0366: الموزّع والمساعد بيتضافوا برقم الموبايل من جوه التطبيق.
-- القرار (main، ١٩ ديسمبر): مفيش دور «موزّع» في التسجيل. الشخص بيسجل عادي،
-- والأوبس بتحوّله موزّع برقمه؛ والموزّع بيضيف مساعده برقمه ويعلّم له الصلاحيات.

/** بيدوّر على الملف برقم الموبايل، بأي شكل مكتوب (٠١٠… / +٢٠١٠… / ٢٠١٠…). */
create or replace function public._profile_by_phone(p_phone text)
returns uuid
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    with d as (
        select nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '') as digits
    )
    select p.id
      from public.profiles p, d
     where d.digits is not null
       and right(regexp_replace(p.phone, '[^0-9]', '', 'g'), 10) = right(d.digits, 10)
     limit 1
$function$;

/** الأوبس بتحوّل حساب موجود لموزّع برقمه. الكود بيتولّد من الاسم لو مش مكتوب. */
create or replace function public.ops_distributor_add_by_phone(p_phone text, p_display_name text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role text;
    v_uid  uuid;
    v_dist public.distributors;
    v_name text := nullif(btrim(coalesce(p_display_name, '')), '');
begin
    select role into v_role from public.profiles where id = auth.uid();
    if v_role is distinct from 'ops' then raise exception 'NOT_OPS'; end if;

    v_uid := public._profile_by_phone(p_phone);
    if v_uid is null then raise exception 'NO_PROFILE_WITH_PHONE'; end if;
    if exists (select 1 from public.distributors where profile_id = v_uid) then
        raise exception 'ALREADY_DISTRIBUTOR';
    end if;

    if v_name is null then
        select full_name into v_name from public.profiles where id = v_uid;
    end if;

    return public.ops_create_distributor(v_uid, null, v_name);
end $function$;

/** الموزّع بيضيف مساعده برقمه ويعلّم له الصلاحيات. الأوبس تقدر كمان. */
create or replace function public.distributor_add_assistant(
    p_phone text,
    p_can_view_orders boolean default false,
    p_can_view_shops boolean default false,
    p_can_approve_shops boolean default false,
    p_can_view_couriers boolean default false,
    p_can_view_money boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid  uuid := auth.uid();
    v_dist public.distributors;
    v_target uuid;
    v_row  public.distributor_team;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into v_dist from public.distributors where profile_id = v_uid;
    if not found and not public.is_ops() then raise exception 'NOT_A_DISTRIBUTOR'; end if;
    if not found then
        raise exception 'PICK_DISTRIBUTOR_FIRST';
    end if;

    v_target := public._profile_by_phone(p_phone);
    if v_target is null then raise exception 'NO_PROFILE_WITH_PHONE'; end if;
    if v_target = v_uid then raise exception 'CANT_ADD_YOURSELF'; end if;
    if exists (select 1 from public.distributor_team t
                where t.profile_id = v_target and t.distributor_id <> v_dist.id) then
        raise exception 'ALREADY_IN_ANOTHER_TEAM';
    end if;

    insert into public.distributor_team (distributor_id, profile_id, is_assistant,
        can_view_shops, can_approve_shops, can_view_couriers, can_view_orders, can_view_money)
    values (v_dist.id, v_target, true,
        coalesce(p_can_view_shops, false), coalesce(p_can_approve_shops, false),
        coalesce(p_can_view_couriers, false), coalesce(p_can_view_orders, false),
        coalesce(p_can_view_money, false))
    on conflict (distributor_id, profile_id) do update
       set is_assistant = true,
           can_view_shops = excluded.can_view_shops,
           can_approve_shops = excluded.can_approve_shops,
           can_view_couriers = excluded.can_view_couriers,
           can_view_orders = excluded.can_view_orders,
           can_view_money = excluded.can_view_money
    returning * into v_row;

    return jsonb_build_object('ok', true, 'profile_id', v_row.profile_id,
                              'name', (select full_name from public.profiles where id = v_row.profile_id));
end $function$;
