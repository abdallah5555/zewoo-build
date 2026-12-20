// حالات قايمة سلات المندوب — بتشتغل من غير داتابيز ولا رندر.
//
//   node --experimental-strip-types scripts/tests/courier-feed-cases.mjs
//
// العيب اللي الفحوص دي بتمنع رجوعه (اتشاف على شاشة المندوب 2026-12-20):
// الشاشة كانت بتوعد المندوب إن السلات بتترتب بالمسافة، وتوري القايمة من غير
// إذن موقع. الترتيب كان بيفضل على straight_km وهو null، فالقايمة تطلع
// بترتيب عشوائي والسطر مش بيقول الحقيقة.
//
// والغرض التاني: `courier_basket_feed` بيرجّع `ready_at` ومش بيرجّع
// `placed_at` خالص، فترتيب «الأحدث» لازم يقرا ready_at.
import { distanceNote, hasDistance, sortCourierFeed } from '../../src/lib/courierFeed.ts';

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

const NOTE = 'السلات مش مرتّبة بالمسافة — فعّل الموقع عشان تشوف الأقرب ليك.';

// من غير موقع: km_from_courier null لكل السلات.
const noLocation = [
  { order_id: 'B', delivery_fee_cents: 2100, straight_km: 9, km_from_courier: null, ready_at: '2026-12-20T10:00:00Z' },
  { order_id: 'A', delivery_fee_cents: 1500, straight_km: 2, km_from_courier: null, ready_at: '2026-12-20T12:00:00Z' },
  { order_id: 'C', delivery_fee_cents: 3000, straight_km: 5, km_from_courier: null, ready_at: '2026-12-20T11:00:00Z' },
];

// بعد إذن الموقع: السيرفر بيرجّع المسافة لكل سلة.
const withLocation = [
  { order_id: 'B', delivery_fee_cents: 2100, straight_km: 9, km_from_courier: 6.4, ready_at: '2026-12-20T10:00:00Z' },
  { order_id: 'A', delivery_fee_cents: 1500, straight_km: 2, km_from_courier: 1.1, ready_at: '2026-12-20T12:00:00Z' },
  { order_id: 'C', delivery_fee_cents: 3000, straight_km: 5, km_from_courier: 3.7, ready_at: '2026-12-20T11:00:00Z' },
];

const ids = (list) => list.map((basket) => basket.order_id);

// ١) من غير موقع: القايمة مش فاضية (السلات بتظهر)، والأحدث الأول، والسطر بيقول الحقيقة.
check('من غير موقع: السلات بتظهر', sortCourierFeed(noLocation, 'near', false).length, 3);
check('من غير موقع: «قريب» بترتب بالأحدث', ids(sortCourierFeed(noLocation, 'near', false)), ['A', 'C', 'B']);
check('من غير موقع: السطر بيظهر', distanceNote(false), NOTE);

// ٢) بعد إذن الموقع: ترتيب بالمسافة، والسطر بيختفي.
check('بالموقع: «قريب» بترتب بالأقرب', ids(sortCourierFeed(withLocation, 'near', true)), ['A', 'C', 'B']);
check('بالموقع: السطر بيختفي', distanceNote(true), null);
check('hasDistance بيشم المسافة لو موجودة', hasDistance(withLocation), true);
check('hasDistance بيقول لأ لما كلها null', hasDistance(noLocation), false);

// ٣) «الأعلى» أجرًا بيشتغل في الحالتين، ومش بيتأثر بالموقع.
check('من غير موقع: «الأعلى» بالأجر', ids(sortCourierFeed(noLocation, 'high', false)), ['C', 'B', 'A']);
check('بالموقع: «الأعلى» بالأجر', ids(sortCourierFeed(withLocation, 'high', true)), ['C', 'B', 'A']);

// ٤) «كاش» بتتفلتر قبل الترتيب — الفلتر نفسه في الشاشة، وهنا بنتأكد إن
//    الترتيب مش بيرجّع حاجة اتشالت.
const cashOnly = withLocation.filter((basket) => basket.order_id !== 'B');
check('كاش: القايمة المفلترة بتترتب بالأقرب', ids(sortCourierFeed(cashOnly, 'cash', true)), ['A', 'C']);

// ٥) اللي السيرفر بيرجّعه فعلاً: ready_at من غير placed_at (ده اللي كشف
//    الترتيب القديم اللي كان بيطلع أقدم الأول).
const readyOnly = [
  { order_id: '9002', delivery_fee_cents: 2100, straight_km: 0.6, km_from_courier: null, ready_at: '2026-12-20T07:42:34Z' },
  { order_id: '9005', delivery_fee_cents: 2100, straight_km: 0.6, km_from_courier: null, ready_at: '2026-12-20T08:34:23Z' },
  { order_id: 'FLCV', delivery_fee_cents: 2100, straight_km: 0, km_from_courier: null, ready_at: '2026-12-20T13:16:35Z' },
];
check('ready_at بس: الأحدث الأول', ids(sortCourierFeed(readyOnly, 'near', false)), ['FLCV', '9005', '9002']);

// ٦) سلة من غير أي تاريخ: تروح آخر القايمة بدل ما تخرّب الترتيب كله.
const missingDate = [
  { order_id: 'X', delivery_fee_cents: 2100, straight_km: 1, km_from_courier: null, ready_at: null, placed_at: null },
  ...readyOnly,
];
check('سلة من غير تاريخ: آخر القايمة', ids(sortCourierFeed(missingDate, 'near', false)), ['FLCV', '9005', '9002', 'X']);

if (failed > 0) {
  console.error(`\n${failed} فحص فشل`);
  process.exit(1);
}
console.log('\nكل فحوص قايمة السلات نجحت');
