-- 0188: شكل رقم الموبايل يتحقق في الداتا، مش في الكلاينت بس.
--
-- normalizePhone في الكلاينت كان بيتأكد من الطول بس، فـ0100000000015 (زيادة صفر)
-- طلعت +2010000000015، وثلاثة حسابات بقيت بأرقام محدش يقدر يدخل بيها. القاعدة
-- اتصلحت في الكلاينت، لكن اللي بيكتب رقم من برّه الكلاينت لسه حر: set_my_phone
-- وops_attach_phone و_wa_ensure_account كلهم بيعتمدوا على normalize_phone،
-- وnormalize_phone نفسها بترجّع نص لأي طول >= 10.
--
-- الشكل الصح لمصري: +20 وبعده 10 أو 11 أو 12 أو 15 وثمانية أرقام.
-- الرقم اللي مش كده بيترفض عند الصف نفسه، أي كان اللي كتبه.
--
-- NOT VALID مقصودة: فيه صف واحد قديم لسه مش مطابق («كابتن تاني QA» بـ
-- +20100000135، تسعة أرقام — ناقص رقم ومش قابل للإصلاح بقاعدة)، وسايبينه
-- زي ما هو بقرار من فوق. القيد بيمنع أي كتابة جديدة غلط من دلوقتي، وبيتجاهل
-- الصفوف القديمة. أول ما الحساب ده يتصلح أو يتشال: alter table ... validate constraint.

alter table public.profiles
    add constraint profiles_phone_shape
    check (phone is null or phone ~ '^\+20(10|11|12|15)[0-9]{8}$')
    not valid;

-- فحص إن القيد موجود وإنه شغال على الجديد بس.
do $$
begin
    if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.profiles'::regclass
           and conname = 'profiles_phone_shape'
    ) then
        raise exception '0188: profiles_phone_shape مش موجود';
    end if;

    if (select convalidated from pg_constraint
         where conrelid = 'public.profiles'::regclass and conname = 'profiles_phone_shape') then
        raise exception '0188: القيد اتفعّل على القديم كمان — كان المفروض NOT VALID';
    end if;
end $$;
