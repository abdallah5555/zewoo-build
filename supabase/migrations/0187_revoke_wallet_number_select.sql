-- 0187: رقم محفظة المحل مش قراية لأي حساب مسجل — النسخة الضيقة من 0180.
--
-- 0180 سحبت address_text وphone وwallet_number مع بعض، و0181 رجّعت التلاتة
-- مؤقتاً عشان الكلاينت. اللي بقى صح بعد 0183 إن عنوان المحل وتليفونه قراية
-- عادية (والمطبخ البيتي محروس في الصف نفسه)، لكن رقم المحفظة مش محتاج يبقى
-- مقروء لأي حد مسجل: مالهاش لازمة في أي شاشة عميل، وصاحب المحل بياخدها من
-- my_shop_private().
--
-- مفيش grant على مستوى الجدول للـselect لـauthenticated (relacl: awdDxtm — من
-- غير r)، فالقراية كلها column-level، وسحب العمود هنا بينفّذ فعلاً. ده الفرق
-- بين الهجرة دي و0180 اللي كانت بتسحب عمود وجدوله متجرّد.
--
-- اللي بيسقط: أي select * أو return=representation على shops من جلسة مسجلة،
-- لأن wallet_number جزء من الصف. الكلاينت لازم يسمّي الأعمدة اللي بيقراها.
-- مسارات السيرفر مش متأثرة: shop_save_my_address وmy_shop_private وops_shops
-- كلهم security definer، بيقروا كـpostgres.

revoke select (wallet_number) on public.shops from authenticated;

-- لو حد رجّع grant الجدول في يوم، السطر ده بيوقّف الهجرة بدل ما يسيبها تتوه.
do $$
begin
    if exists (
        select 1 from information_schema.table_privileges
         where table_schema = 'public' and table_name = 'shops'
           and grantee = 'authenticated' and privilege_type = 'SELECT'
    ) then
        raise exception '0187: authenticated عنده SELECT على مستوى جدول shops — سحب العمود مش هينفّذ';
    end if;

    if exists (
        select 1 from information_schema.column_privileges
         where table_schema = 'public' and table_name = 'shops'
           and column_name = 'wallet_number'
           and grantee in ('authenticated', 'anon')
           and privilege_type = 'SELECT'
    ) then
        raise exception '0187: wallet_number لسه مقروء';
    end if;

    if not exists (
        select 1 from information_schema.column_privileges
         where table_schema = 'public' and table_name = 'shops'
           and column_name = 'address_text'
           and grantee = 'authenticated' and privilege_type = 'SELECT'
    ) then
        raise exception '0187: address_text اتسحب بالغلط';
    end if;

    if not exists (
        select 1 from information_schema.column_privileges
         where table_schema = 'public' and table_name = 'shops'
           and column_name = 'phone'
           and grantee = 'authenticated' and privilege_type = 'SELECT'
    ) then
        raise exception '0187: phone اتسحب بالغلط';
    end if;
end $$;
