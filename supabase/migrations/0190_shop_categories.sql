-- 0190: تصنيف المحلات اللي فاضل من غير category — من النوع اللي هي عليه فعلاً.
--
-- ٨ من ١٢ محل عندهم category = null، منهم ٤ معتمدين ومفتوحين وأي حساب مسجل
-- بيقدر يقراهم. ده مش حالة حد صمّمها.
--
-- القيم المسموحة: مفيش CHECK على shops.category خالص — العمود نص حر. اللي
-- مستخدم فعلاً في الداتا قيمتين بس: 'restaurant' و'home_food'. (0178 عدّلت
-- CHECK بتاع help_articles، مش بتاع shops.) فالهجرة دي بتستخدم القيمتين
-- الموجودين، ومش بتخترع تالتة.
--
-- القاعدة: التصنيف من seller_kind. وبنكتب بس للصفوف اللي اسمها متفق مع نوعها،
-- عشان ما نكتبش تصنيف على صف إحنا مش متأكدين منه. الصفوف اللي اسمها «مطبخ»
-- ونوعها restaurant سايبينها زي ما هي — دي محتاجة قرار من صاحبها، مش تخمين.

-- ١) المطاعم: الاسم بيقول مطعم والنوع restaurant.
update public.shops
   set category = 'restaurant', updated_at = now()
 where category is null
   and seller_kind = 'restaurant'
   and name like 'مطعم%';

-- ٢) مطابخ البيت: الاسم بيقول مطبخ والنوع home_kitchen.
update public.shops
   set category = 'home_food', updated_at = now()
 where category is null
   and seller_kind = 'home_kitchen'
   and name like 'مطبخ%';

-- ٣) فحص: كل صف لسه من غير تصنيف لازم يكون اسمه ونوعه مختلفين (يعني مستني
--    قرار)، ومفيش صف اتكتب له تصنيف مش من القيمتين المستخدمتين.
do $$
declare
    v_wrong text;
begin
    select string_agg(name, ', ') into v_wrong
      from public.shops
     where category is not null and category not in ('restaurant', 'home_food');
    if v_wrong is not null then
        raise exception '0190: تصنيف مش من القيمتين: %', v_wrong;
    end if;

    select string_agg(name, ', ') into v_wrong
      from public.shops
     where category is null
       and ((seller_kind = 'restaurant' and name like 'مطعم%')
         or (seller_kind = 'home_kitchen' and name like 'مطبخ%'));
    if v_wrong is not null then
        raise exception '0190: صفوف اسمها متفق مع نوعها ولسه من غير تصنيف: %', v_wrong;
    end if;
end $$;
