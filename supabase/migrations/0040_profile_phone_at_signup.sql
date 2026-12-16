-- كل حساب بيتعمل بالرقم، فلازم البروفايل يطلع ورقمه مكتوب من أول لحظة.
-- التسجيل بيكتب الرقم بعد كده بـset_my_phone، لكن لو الكلاينت وقع في النص أو
-- الحساب اتعمل من غير النداء ده، البروفايل بيفضل من غير رقم، وساعتها المندوب
-- مبيشوفش رقم العميل خالص. فالكتابة بقت من جوه إنشاء البروفايل نفسه.

begin;

create or replace function public.create_my_profile(p_role text, p_full_name text default null)
returns public.profiles
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_id      uuid := auth.uid();
    v_email   text;
    v_phone   text;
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

    -- حساب الرقم اتعمل بإيميل داخلي ثابت p<الرقم>@phone.delivery.app،
    -- وده أوضح مصدر للرقم وقت الإنشاء.
    select u.email into v_email from auth.users u where u.id = v_id;
    v_phone := public.normalize_phone(
        case
            when v_email ~ '^p[0-9]{10,15}@phone\.delivery\.app$'
                then substring(v_email from '^p([0-9]{10,15})@')
            else null
        end);

    begin
        insert into public.profiles (id, role, full_name, phone)
        values (v_id, p_role, nullif(btrim(coalesce(p_full_name, '')), ''), v_phone)
        returning * into v_profile;
    exception
        -- رقم مكرر مش سبب يفشّل التسجيل: البروفايل يتعمل من غير رقم،
        -- وشاشة تأكيد الرقم بعدها بتخليه يكتب رقم تاني.
        when unique_violation then
            insert into public.profiles (id, role, full_name)
            values (v_id, p_role, nullif(btrim(coalesce(p_full_name, '')), ''))
            returning * into v_profile;
    end;

    return v_profile;
end $$;

revoke all on function public.create_my_profile(text, text) from public;
grant execute on function public.create_my_profile(text, text) to authenticated;

-- اللي بروفايله فاضي من الرقم وهو أصلاً داخل بالرقم، بنكمّله مرة واحدة.
update public.profiles p
   set phone = public.normalize_phone(substring(u.email from '^p([0-9]{10,15})@')),
       updated_at = now()
  from auth.users u
 where u.id = p.id
   and p.phone is null
   and u.email ~ '^p[0-9]{10,15}@phone\.delivery\.app$'
   and not exists (
       select 1 from public.profiles q
        where q.id <> p.id
          and public.normalize_phone(q.phone) =
              public.normalize_phone(substring(u.email from '^p([0-9]{10,15})@')));

notify pgrst, 'reload schema';

commit;
