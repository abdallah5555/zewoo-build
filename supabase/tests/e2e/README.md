# سيناريوهات أوردر كاملة (بتترجع في الآخر)

كل ملف هنا بيمشي دورة أوردر حقيقية على RPCs الإنتاج، جوه معاملة واحدة،
وبيعمل `rollback` في الآخر: مفيش صف بيفضل، ومفيش فلوس بتتحرك.

    QFILE=supabase/tests/e2e/cash-order-full.sql node /tmp/dbmulti.js
    QFILE=supabase/tests/e2e/transfer-order.sql node /tmp/dbmulti.js
    QFILE=supabase/tests/e2e/customer-not-answering.sql node /tmp/dbmulti.js

- `cash-order-full.sql`: طلب → قبول → تجهيز → استلام مندوب → استلام من المحل →
  تحصيل التوصيل → تحصيل الكاش → تسليم بالكود، وبعدها يطبع صفوف `cash_ledger` بالجنيه
  ويتأكد إن كل نوع صف واحد بس (مفيش تكرار).
- `transfer-order.sql`: أوردر محفظة → المحل يقبل → العميل يقول «حوّلت» →
  المحل يأكد التحويل، ويتأكد إن مفيش أي صف كاش.
- `customer-not-answering.sql`: المندوب بيقول «العميل مش بيرد» والأوردر في الطريق،
  ويتأكد إن الأوردر ما اتلغاش والفلوس ما اتحركتش.

الملفات دي بتشتغل على fixtures الاختبار (محل `1605974e…`، عميل `66c0b8a3…`،
مندوب `edafbb98…`). أي تغيير في أسماء الـRPCs أو الحالات لازم يتنقل هنا.
