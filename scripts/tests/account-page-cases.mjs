// صفحة «حسابي» لكل دور — من غير رندر ولا متصفح.
//
//   node --experimental-strip-types scripts/tests/account-page-cases.mjs
//
// اللي بتمنعه: حارس المسارات في `app/_layout.tsx` كان بيسمح بمسار الدور بس،
// فالمندوب/صاحب المحل/الأوبس يتولو لصفحتهم ويفقدوا «تسجيل الخروج» بالكامل.
import { isAccountPage } from '../../src/lib/routeAccess.ts';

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

check('مسار /profile معروف', isAccountPage(['(customer)', 'profile']), true);
check('مسار /customer مش صفحة الحساب', isAccountPage(['(customer)']), false);
check('مسار /profile/<حاجة> لسه صفحة الحساب', isAccountPage(['(customer)', 'profile', 'x']), true);
check('مسار المحل مش صفحة الحساب', isAccountPage(['(shop)']), false);
check('مسار المندوب مش صفحة الحساب', isAccountPage(['(courier)']), false);
check('مسار فاضي', isAccountPage([]), false);
check('الويب بيشيل المجموعة: /profile', isAccountPage(['profile']), true);
check('الويب: /customer', isAccountPage(['customer']), false);
check('بالمسار الصريح /profile', isAccountPage([], '/profile'), true);
check('بالمسار /shop/profile مش صفحة الحساب', isAccountPage([], '/shop/profile'), true);
check('بالمسار /customer', isAccountPage([], '/customer'), false);

if (failed > 0) {
  console.error(`\n${failed} فحص فشل`);
  process.exit(1);
}
console.log('\nكل فحوص صفحة الحساب نجحت');
