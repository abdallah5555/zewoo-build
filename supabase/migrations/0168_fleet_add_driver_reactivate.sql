-- 0168 (مطبّقة): fleet_add_driver must reactivate a driver that was removed, not insert a
-- second row. fleet_remove_driver sets is_active=false and left_at=now(), so the
-- row stays; the plain insert in fleet_add_driver then hits
--   duplicate key value violates unique constraint "fleet_members_fleet_id_courier_id_key"
--   Key (courier_id)=(...) already exists   [23505]
-- and the captain cannot undo his own tap. Reproduced live on 13 Dec 20:38.
--
-- Only the insert changes. Nothing else in the function moves.
create or replace function public.fleet_add_driver(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid     uuid := auth.uid();
    v_fleet   public.fleets;
    v_profile public.profiles;
    v_phone   text := public.normalize_phone(p_phone);
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into v_fleet from public.fleets where captain_id = v_uid;
    if not found then raise exception 'NO_FLEET'; end if;

    if v_phone is null then raise exception 'PHONE_INVALID'; end if;

    select * into v_profile from public.profiles where public.normalize_phone(phone) = v_phone limit 1;
    if not found then raise exception 'NO_SUCH_ACCOUNT'; end if;
    if v_profile.role <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    if v_profile.id = v_uid then raise exception 'CANNOT_ADD_SELF'; end if;

    if exists (select 1 from public.fleet_members where courier_id = v_profile.id and is_active) then
        raise exception 'ALREADY_IN_FLEET';
    end if;

    -- القيد الحقيقي على الجدول unique (courier_id) وحده، مفيش قيد مركّب
    -- (fleet_id, courier_id). فالصف اللي اترجع بـon conflict (fleet_id, courier_id)
    -- بيرمي 42P10 وقت التنفيذ. والصف هنا واحد لكل مندوب، فالتعارض على courier_id
    -- هو اللي بيحصل فعلاً، وبننقله للأسطول اللي بيضيفه دلوقتي.
    insert into public.fleet_members (fleet_id, courier_id) values (v_fleet.id, v_profile.id)
    on conflict (courier_id) do update
       set fleet_id  = v_fleet.id,
           is_active = true,
           left_at   = null;

    return jsonb_build_object('ok', true, 'courier_id', v_profile.id);
end;
$function$;
