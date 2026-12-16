-- Keyword boosts found by testing the search with real questions.
-- The answers were right; these make the right article win more often.
update help_articles set keywords = keywords || ' اسعار سعر السعر بكام كام حساب رسوم التوصيل بيتحسب'
 where slug in ('customer-delivery-fee','general-fees');
update help_articles set keywords = keywords || ' بارد سخن مش نضيف اكل بايظ'
 where slug='customer-cold';
update help_articles set keywords = keywords || ' ناقص ناقصة صنف مش موجود'
 where slug='customer-missing-item';
update help_articles set keywords = keywords || ' عميل مش بيرد تليفون مقفول'
 where slug in ('courier-customer-absent','courier-wrong-address');

update help_articles set keywords='اشعار نوتيفيكيشن مفيش صوت لما بيجي طلب تنبيه'
 where slug='shop-no-notification';
update help_articles set keywords = keywords || ' وظايف وظيفة شغل مطلوب تعيين تقديم سي في'
 where slug in ('join-courier','join-shop');
update help_articles set keywords = keywords || ' بكام التوصيل رسوم'
 where slug='customer-delivery-fee';

update help_articles set keywords = replace(keywords,' مندوبين','')
 where category='courier' and slug <> 'join-courier';
update help_articles set keywords = keywords || ' وظايف وظيفة وظائف شغل مطلوب تعيين تقديم مندوبين'
 where slug='join-courier';

update help_articles set keywords='موتوسيكل عجلة عربية شروط رخصة'
 where slug='courier-bike';
update help_articles set keywords = keywords || ' اشتغل عايز اشتغل اقدم'
 where slug='join-courier';

-- courier questions should match 'مندوب' wording
update help_articles set keywords = keywords || ' مندوب شغل المندوب'
 where category='courier' and keywords not like '%مندوب%';
