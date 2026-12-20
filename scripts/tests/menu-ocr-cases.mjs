// تحويل نص OCR لصفوف منيو — من غير كاميرا ولا تليفون.
//
//   node --experimental-strip-types scripts/tests/menu-ocr-cases.mjs
import { parseMenuText, toAsciiDigits } from '../../src/lib/menuOcr.ts';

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

check('أرقام عربية → إنجليزية', toAsciiDigits('فول ١٥'), 'فول 15');
check('أرقام فارسية → إنجليزية', toAsciiDigits('شاي ۵'), 'شاي 5');

check(
  'اسم وسعر في سطر',
  parseMenuText('فول 15\nطعمية 10'),
  [
    { name: 'فول', price: '15' },
    { name: 'طعمية', price: '10' },
  ],
);

check(
  'اسم وسعر بأرقام عربية وكلمة جنيه',
  parseMenuText('كشري ٢٥ جنيه'),
  [{ name: 'كشري', price: '25' }],
);

check(
  'اسم في سطر والسعر في اللي بعده',
  parseMenuText('بطاطس\n20\nشاي\n5'),
  [
    { name: 'بطاطس', price: '20' },
    { name: 'شاي', price: '5' },
  ],
);

check(
  'سطر من غير سعر بيتشال',
  parseMenuText('مشروبات\nفول 15'),
  [{ name: 'فول', price: '15' }],
);

check(
  'الاسم المكرر بيتشال',
  parseMenuText('فول 15\nفول 20'),
  [{ name: 'فول', price: '15' }],
);

check(
  'رقم كبير مش سعر',
  parseMenuText('فول 2024'),
  [],
);

check('٩٩٩ جنيه لسه سعر', parseMenuText('مشاوي مشكلة 999'), [{ name: 'مشاوي مشكلة', price: '999' }]);
check('١٠٠٠ مش سعر', parseMenuText('مشاوي مشكلة 1000'), []);

check(
  'نقط وشرطات بين الاسم والسعر',
  parseMenuText('عصير برتقال - ٣٠\nمياه: ٥'),
  [
    { name: 'عصير برتقال', price: '30' },
    { name: 'مياه', price: '5' },
  ],
);

check(
  'السعر العشري بيتحول',
  parseMenuText('كيكة 12.5'),
  [{ name: 'كيكة', price: '12.5' }],
);

check(
  'السطر الفاضي مش بيخرّب',
  parseMenuText('\n\nفول 15\n\n'),
  [{ name: 'فول', price: '15' }],
);

if (failed > 0) {
  console.error(`\n${failed} فحص فشل`);
  process.exit(1);
}
console.log('\nكل فحوص قراءة المنيو نجحت');
