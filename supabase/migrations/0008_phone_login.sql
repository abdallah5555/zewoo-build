-- الهاتف هو معرّف الدخول.
-- الحساب تحت الغطاء لسه حساب إيميل في Supabase، وكل رقم ليه عنوان داخلي
-- ثابت p<الرقم>@phone.delivery.app، عشان ما نحتاجش مزوّد SMS عشان نشتغل.

create or replace function public.normalize_phone(p_phone text)
returns text
language plpgsql immutable set search_path = public, pg_temp
as $$
declare
    d text;
begin
    if p_phone is null then return null; end if;
    d := regexp_replace(p_phone, '[^0-9]', '', 'g');
    if d = '' then return null; end if;

    if left(d, 4) = '0020' then
        d := substr(d, 3);
    elsif left(d, 2) = '20' then
        d := d;
    elsif left(d, 1) = '0' then
        d := '20' || substr(d, 2);
    elsif length(d) = 10 and left(d, 1) = '1' then
        d := '20' || d;
    end if;

    if length(d) < 10 then return null; end if;
    return '+' || d;
end $$;

-- رقم واحد لحساب واحد
create unique index if not exists profiles_phone_unique
    on public.profiles (public.normalize_phone(phone))
    where phone is not null;

-- الشاشة بتسأل قبل ما تعمل الحساب. متاحة قبل الدخول.
create or replace function public.phone_available(p_phone text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
    select public.normalize_phone(p_phone) is not null
       and not exists (
            select 1 from public.profiles
             where public.normalize_phone(phone) = public.normalize_phone(p_phone))
$$;
revoke all on function public.phone_available(text) from public;
grant execute on function public.phone_available(text) to anon, authenticated;

-- صاحب الحساب يربط رقمه بنفسه بعد إنشاء الحساب
create or replace function public.set_my_phone(p_phone text)
returns public.profiles
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_me      uuid := auth.uid();
    v_phone   text := public.normalize_phone(p_phone);
    v_profile public.profiles;
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if v_phone is null then raise exception 'PHONE_INVALID'; end if;
    if exists (select 1 from public.profiles
                where public.normalize_phone(phone) = v_phone and id <> v_me) then
        raise exception 'PHONE_TAKEN';
    end if;

    update public.profiles
       set phone = v_phone, updated_at = now()
     where id = v_me
    returning * into v_profile;

    if not found then raise exception 'NO_PROFILE'; end if;
    return v_profile;
end $$;
revoke all on function public.set_my_phone(text) from public;
grant execute on function public.set_my_phone(text) to authenticated;

-- الـops بيربط رقم بحساب قديم، عشان أصحاب الحسابات اللي اتعملت بالإيميل يدخلوا بالرقم
create or replace function public.ops_attach_phone(p_profile_id uuid, p_phone text)
returns public.profiles
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_phone   text := public.normalize_phone(p_phone);
    v_profile public.profiles;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    if v_phone is null then raise exception 'PHONE_INVALID'; end if;
    if exists (select 1 from public.profiles
                where public.normalize_phone(phone) = v_phone and id <> p_profile_id) then
        raise exception 'PHONE_TAKEN';
    end if;

    update public.profiles
       set phone = v_phone, updated_at = now()
     where id = p_profile_id
    returning * into v_profile;

    if not found then raise exception 'NO_PROFILE'; end if;
    return v_profile;
end $$;
revoke all on function public.ops_attach_phone(uuid, text) from public;
grant execute on function public.ops_attach_phone(uuid, text) to authenticated;
