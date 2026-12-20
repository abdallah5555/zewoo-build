// حالات فلوس ثابتة — بتشتغل من غير داتابيز، وبتمسك أي تعديل بيكسر الأرقام.
//
//   node --experimental-strip-types scripts/tests/money-cases.mjs
//
// الأرقام من أوردرات حقيقية: ١٢٠ حاجات + ٢١ توصيل = ١٤١، و٤٥ + ٢٧ = ٧٢.
import { openCashByOrder } from '../../src/lib/opsMoney.ts';

let failed = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) {
    failed += 1;
    console.error(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`);
  } else {
    console.log(`✓ ${name}`);
  }
}

// حالة ١: ١٢٠ حاجات + ٢١ توصيل = ١٤١. المحل ١٢٠، المندوب ٢١، عمولة المنصة صفر.
const case1 = [
  { order_id: 'o1', kind: 'courier_collected_customer', amount_cents: 12000 },
  { order_id: 'o1', kind: 'courier_collected_delivery', amount_cents: 2100 },
  { order_id: 'o1', kind: 'courier_paid_shop', amount_cents: 12000 },
  { order_id: 'o1', kind: 'courier_delivery_earning', amount_cents: 2100 },
];
const r1 = openCashByOrder(case1)['o1'];
check('١٢٠ + ٢١ = ١٤١ (المحل ١٢٠ · المندوب ٢١)', r1, { collected: 14100, paidShop: 12000, owed: 2100 });
check('الفرق صفر: المقبوض = المحل + المندوب', r1.collected - (r1.paidShop + r1.owed), 0);

// حالة ٢: ٤٥ + ٢٧ = ٧٢ (الأوردر اللي اتقاس النهاردة).
const case2 = [
  { order_id: 'o2', kind: 'courier_collected_customer', amount_cents: 4500 },
  { order_id: 'o2', kind: 'courier_collected_delivery', amount_cents: 2700 },
];
const r2 = openCashByOrder(case2)['o2'];
check('٤٥ + ٢٧ = ٧٢', r2, { collected: 7200, paidShop: 0, owed: 0 });

// حالة ٣: صفوف من غير أوردر بتتجاهل، والأنواع التانية مش بتتحسب.
const r3 = openCashByOrder([
  { order_id: null, kind: 'courier_collected_customer', amount_cents: 999 },
  { order_id: 'o3', kind: 'something_else', amount_cents: 500 },
]);
check('صفوف من غير أوردر/أنواع غريبة = صفر', Object.keys(r3), ['o3']);
check('أنواع غريبة مش بتتحسب', r3['o3'], { collected: 0, paidShop: 0, owed: 0 });

if (failed > 0) {
  console.error(`\n${failed} حالة فشلت`);
  process.exit(1);
}
console.log('\nكل حالات الفلوس عدّت');
