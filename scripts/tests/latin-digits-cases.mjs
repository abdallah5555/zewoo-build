// الأرقام في الواجهة لاتينية — من غير متصفح.
//
//   node --experimental-strip-types scripts/tests/latin-digits-cases.mjs
import { latinDigits } from '../../src/lib/format.ts';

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

check('أرز ٥ كيلو', latinDigits('أرز ٥ كيلو'), 'أرز 5 كيلو');
check('أرقام عربية كلها', latinDigits('١٢٣٤٥٦٧٨٩٠'), '1234567890');
check('أرقام فارسية', latinDigits('۱۲۳۴۵'), '12345');
check('لاتيني زي ما هو', latinDigits('أرز 5 كيلو'), 'أرز 5 كيلو');
check('مخلوط', latinDigits('طقم ٢ × ٣'), 'طقم 2 × 3');
check('فاضي', latinDigits(''), '');
check('null', latinDigits(null), '');

if (failed > 0) {
  console.error(`\n${failed} فحص فشل`);
  process.exit(1);
}
console.log('\nكل الفحوص نجحت');
