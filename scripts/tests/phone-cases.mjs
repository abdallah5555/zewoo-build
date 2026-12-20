// حالات رقم الموبايل في شاشة الدخول — من غير متصفح ولا داتابيز.
//
//   node --experimental-strip-types scripts/tests/phone-cases.mjs
//
// اللي الفحوص دي بتمنعه: رقم مظبوط بيتقال عليه «اكتب رقم موبايل صح» — سواء
// لأنه مكتوب بمسافات/شرطات، أو بـ+20، أو بأرقام عربية على كيبورد عربي.
import { normalizePhone } from '../../src/lib/phone.ts';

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

check('رقم عادي', normalizePhone('01155550006'), '+201155550006');
check('بمسافات', normalizePhone('011 5555 0006'), '+201155550006');
check('بشرطة', normalizePhone('011-5555-0006'), '+201155550006');
check('بـ+20', normalizePhone('+201155550006'), '+201155550006');
check('بـ0020', normalizePhone('00201155550006'), '+201155550006');
check('بدون صفر', normalizePhone('1155550006'), '+201155550006');
check('أرقام عربية', normalizePhone('٠١١٥٥٥٥٠٠٠٦'), '+201155550006');
check('أرقام فارسية', normalizePhone('۰۱۱۵۵۵۵۰۰۰۶'), '+201155550006');
check('فاضي', normalizePhone(''), null);
check('ناقص', normalizePhone('0115555000'), null);
check('زيادة رقم', normalizePhone('011555500061'), null);
check('أرضي مش موبايل', normalizePhone('0223456789'), null);

if (failed > 0) {
  console.error(`\n${failed} فحص فشل`);
  process.exit(1);
}
console.log('\nكل فحوص الرقم نجحت');
