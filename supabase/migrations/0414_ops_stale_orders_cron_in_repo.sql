-- 0414: تسجيل جدولة كانت شغالة في القاعدة ومش في الريبو.
--
-- `ops-stale-orders` بينادي `_ops_tg_stale_orders(10)` كل ٥ دقايق (تنبيه تيليجرام
-- للأوبس على أوردر قاعد مستني مندوب، مرة واحدة لكل أوردر). الدالة نفسها موجودة
-- في 0102، لكن الجدولة نفسها **مش موجودة في أي migration** — شغالة من ١١ ديسمبر
-- (٣١٩٤ تشغيل) ومحدش كان هيلاقيها في الكود.
--
-- القاعدة الجديدة (Main، ٢٢ ديسمبر): أي تغيير في القاعدة يمشي في ميجريشن.
-- الميجريشن ده بيسجّل الجدولة زي ما هي بالظبط — نفس الاسم ونفس الأمر — **من غير
-- ما يغيّر سلوك**: لو الـjob موجود مش بيلمسه، ولو مش موجود بينشئه.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

do $mig$
begin
    if exists (select 1 from cron.job where jobname = 'ops-stale-orders') then
        raise notice 'ops-stale-orders: موجود بالفعل — مفيش تغيير';
    else
        perform cron.schedule('ops-stale-orders', '*/5 * * * *', 'select public._ops_tg_stale_orders(10)');
        raise notice 'ops-stale-orders: اتجدول من الميجريشن';
    end if;
end $mig$;
