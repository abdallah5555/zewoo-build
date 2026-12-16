-- ============================================================
-- 0002_accounts — إنشاء البروفايل بعد التسجيل + تعديل الدور من السيرفر
-- بيتلزق في Supabase SQL Editor مرة واحدة. آمن لو اتلزق تاني.
-- ============================================================

-- المستخدم بيعمل بروفايله بنفسه بعد التسجيل، بدور من التلات أدوار المسموحة.
-- ops مش من ضمنهم: حسابات ops بتتعمل من الداشبورد.
create or replace function public.create_my_profile(p_role text, p_full_name text default null)
returns public.profiles
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_id      uuid := auth.uid();
    v_profile public.profiles;
begin
    if v_id is null then
        raise exception 'NOT_AUTHENTICATED';
    end if;
    if p_role is null or p_role not in ('customer', 'shop', 'courier') then
        raise exception 'ROLE_NOT_ALLOWED';
    end if;
    if exists (select 1 from public.profiles where id = v_id) then
        raise exception 'PROFILE_EXISTS';
    end if;

    insert into public.profiles (id, role, full_name)
    values (v_id, p_role, nullif(btrim(coalesce(p_full_name, '')), ''))
    returning * into v_profile;

    return v_profile;
end $$;

revoke all on function public.create_my_profile(text, text) from public;
grant execute on function public.create_my_profile(text, text) to authenticated;

-- الدور ما يتغيّرش بعد الإنشاء غير بإيد الـops.
-- التعديل من SQL Editor أو service role (من غير مستخدم داخل) مسموح،
-- عشان الإدارة تقدر تظبط الحسابات من غير ما تفك الـtrigger.
create or replace function public.guard_profile_role()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if new.role <> old.role
       and auth.uid() is not null
       and public.my_role() <> 'ops' then
        raise exception 'ROLE_CHANGE_NOT_ALLOWED';
    end if;
    new.updated_at := now();
    return new;
end $$;

notify pgrst, 'reload schema';
