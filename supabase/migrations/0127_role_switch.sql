-- 0127: مفتاح تجربة لكل دور لحساب عبدالله.
--
-- الشاشة في التطبيق بتخليه يجرب العميل والمحل والمندوب والأوبس. المشكلة إن
-- profiles_role_guard بترفض تغيير الدور لأي حد مش أوبس، فهو يقدر يخرج من
-- الأوبس وما يقدرش يرجع. الحل هنا في السيرفر: دالة واحدة بتغيّر الدور وبتجهز
-- صفوف القدرة اللي الدور محتاجها في نفس المعاملة.
--
-- البوابة على البروفايل بتاعه بالذات (مش على «أوبس»)، فأي أوبس تاني بعد كده
-- بياخد NOT_ALLOWED. تغيير الدور نفسه مسموح من الدالة دي بس، عن طريق علم
-- في الجلسة بيتظبط جوه الدالة وينتهي مع المعاملة.

begin;

create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if new.role <> old.role
       and auth.uid() is not null
       and public.my_role() <> 'ops'
       and coalesce(current_setting('delivery.role_switch', true), '') <> 'on' then
        raise exception 'ROLE_CHANGE_NOT_ALLOWED';
    end if;
    new.updated_at := now();
    return new;
end $$;

create or replace function public.switch_my_role(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_me        uuid := auth.uid();
    v_owner     uuid := 'fd7722e3-dba9-46bd-ae41-ea853a97daeb';
    v_zone      public.zones;
    v_shop      public.shops;
    v_shop_id   uuid;
    v_dropped   integer := 0;
    v_made      integer := 0;
    v_test_name text := 'محل تجربة — عبدالله';
begin
    if v_me is null then raise exception 'NOT_AUTHENTICATED'; end if;
    -- بوابة واحدة: حسابه هو. مش «أوبس»، عشان أي أوبس تاني ما يلاقيش المفتاح.
    if v_me <> v_owner then raise exception 'NOT_ALLOWED'; end if;
    if p_role is null or p_role not in ('customer', 'shop', 'courier', 'ops') then
        raise exception 'BAD_ROLE';
    end if;

    -- ١) نشيل اللي مش بتاع الدور الجديد، عشان ما يفضلش صف قديم معلّق.
    if p_role <> 'courier' then
        delete from public.couriers where profile_id = v_me;
        if found then v_dropped := v_dropped + 1; end if;
    end if;

    if p_role <> 'shop' then
        -- محل التجربة بالاسم بالظبط، ومش بنلمس أي محل فيه أوردر.
        select s.id into v_shop_id
          from public.shops s
         where s.name = v_test_name
           and exists (select 1 from public.shop_members m
                        where m.shop_id = s.id and m.profile_id = v_me)
           and not exists (select 1 from public.order_shops os where os.shop_id = s.id)
         limit 1;
        if v_shop_id is not null then
            delete from public.shop_members where shop_id = v_shop_id;
            delete from public.shops where id = v_shop_id;
            v_dropped := v_dropped + 1;
        else
            delete from public.shop_members m
             using public.shops s
             where m.shop_id = s.id and m.profile_id = v_me and s.name = v_test_name;
        end if;
    end if;

    -- ٢) نجهّز اللي الدور الجديد محتاجه.
    if p_role = 'courier' then
        insert into public.couriers (profile_id, review_status, details_at, submitted_at, is_available)
        values (v_me, 'approved', now(), now(), false)
        on conflict (profile_id) do update
            set review_status = 'approved', is_suspended = false;
        v_made := v_made + 1;
    end if;

    if p_role = 'shop' then
        select s.id into v_shop_id
          from public.shops s
          join public.shop_members m on m.shop_id = s.id
         where m.profile_id = v_me and s.name = v_test_name
         limit 1;

        if v_shop_id is null then
            select * into v_zone from public.zones where is_active order by created_at limit 1;
            if not found then raise exception 'NO_ZONE'; end if;

            insert into public.shops (zone_id, name, address_text, lat, lng, prep_minutes, is_open, review_status)
            values (v_zone.id, v_test_name, 'محل تجربة — مش محل حقيقي', v_zone.center_lat, v_zone.center_lng,
                    10, true, 'approved')
            returning * into v_shop;

            insert into public.shop_members (shop_id, profile_id, is_owner, role)
            values (v_shop.id, v_me, true, 'owner');

            v_shop_id := v_shop.id;
            v_made := v_made + 1;
        else
            update public.shop_members set role = 'owner', is_owner = true
             where shop_id = v_shop_id and profile_id = v_me;
        end if;
    end if;

    -- ٣) الدور نفسه. العلم بيسمح بالتغيير من الدالة دي بس.
    perform set_config('delivery.role_switch', 'on', true);
    update public.profiles set role = p_role where id = v_me;
    perform set_config('delivery.role_switch', 'off', true);

    return jsonb_build_object(
        'role', p_role,
        'profile_id', v_me,
        'shop_id', v_shop_id,
        'courier', p_role = 'courier',
        'made', v_made,
        'dropped', v_dropped);
end $$;

revoke all on function public.switch_my_role(text) from public, anon;
grant execute on function public.switch_my_role(text) to authenticated;

notify pgrst, 'reload schema';
commit;
