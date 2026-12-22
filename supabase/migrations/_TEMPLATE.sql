-- قاعدة إلزامية (٢٢ ديسمبر): أي تغيير في القاعدة يمشي في الملف ده — ممنوع
-- cron.schedule أو أي DDL/DML بيفضل في القاعدة من برّه ميجريشن. الاستثناء
-- الوحيد: SQL جوّه begin … rollback للفحص. التفاصيل في docs/CODE-RULES.md.
-- قالب أي migration جديد. انسخ الملف ده وسمّيه بالرقم اللي بعده.
--
-- قاعدة الأقفال (قرار Main ٢٢ ديسمبر، بعد deadlock 40P01 على شاشة الأرباح):
-- الـmigration بيمس جدول بيقراه التطبيق، فلازم يستنى القفل **بحد أقصى** بدل ما
-- يدخل deadlock مع استعلام شغال ويعمل 500 لعميل. لو الحد خلص، الـmigration
-- بيفشل بصوت عالي (55P03) وبيتسجل — مش بيعدّي نصّ نص.
--
-- الأرقام: ٣ ثواني كفاية لأي قفل بيقعد جزء من الثانية، ولو الجدول مشغول فعلًا
-- الأفضل نفشل ونعيد في وقت هادي بدل ما نعلّق الطلبات.
set local lock_timeout = '3s';
-- سقف زمني للجملة نفسها، عشان migration بطيء ما يمسكش الجدول لثواني طويلة.
set local statement_timeout = '30s';

-- من هنا: غيّر/أضف. أمثلة:
-- alter table public.example add column if not exists note text;
-- create index if not exists example_note_idx on public.example (note);
