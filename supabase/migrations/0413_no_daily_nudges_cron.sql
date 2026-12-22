-- 0413: رسائل التشجيع مش بتشتغل قبل الإطلاق.
--
-- قرار Main ١٧ ديسمبر ١٦:٤٦ (تودو «رسائل تشجيع للاستخدام على حسب دور كل
-- واحد»): الـjob نفسه يتشال من الجدولة، مش يتعطّل جدول. المصدر اللي كان
-- مشغّله أمر مباشر على القاعدة (`cron.schedule('daily-nudges','*/30 * * * *')`)
-- من غير migration — فقاعدة جديدة كانت هترجّعه من 0125 و0138. الميجريشن ده
-- بيشيله ويقفل الباب: أي حد عايز يرجّعه وقت الإطلاق بيعملها بأمر مكتوب هنا.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

do $mig$
begin
    if exists (select 1 from cron.job where jobname = 'daily-nudges') then
        perform cron.unschedule('daily-nudges');
        raise notice 'daily-nudges: اتشال من الجدولة (قرار الإطلاق ١٧ ديسمبر)';
    else
        raise notice 'daily-nudges: كان مقفول أصلاً';
    end if;
end $mig$;

-- الحرس: بعد الشيل مفيش job بالاسم ده. لو رجع في نفس التشغيل، الميجريشن يفشل
-- بصوت عالي بدل ما يعدّي والجدولة شغالة.
do $mig$
begin
    if exists (select 1 from cron.job where jobname = 'daily-nudges') then
        raise exception 'daily-nudges لسه مجدول — الميجريشن مش هيمشي وهو شغال';
    end if;
end $mig$;

-- أمر الرجوع وقت الإطلاق (يتنفذ بإيد وبإذن، مش من هنا):
--   select cron.schedule('daily-nudges', '0 15-20 * * *', 'select public.send_daily_nudges()');
