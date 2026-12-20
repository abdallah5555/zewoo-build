// صف العروض: مفيش صورتين متطابقتين في نفس الصف.
//
//   node --experimental-strip-types scripts/tests/offer-row-cases.mjs
import { distinctByPhoto } from '../../src/lib/offerRow.ts';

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

const p = (id, url) => ({ id, image_url: url });

check('٣ كروت بنفس الصورة → كارت واحد', distinctByPhoto([p('a', 'x'), p('b', 'x'), p('c', 'x')]).map((r) => r.id), ['a']);
check('صور مختلفة كلها بتفضل', distinctByPhoto([p('a', 'x'), p('b', 'y'), p('c', 'z')]).map((r) => r.id), ['a', 'b', 'c']);
check('بدون صورة مش تكرار', distinctByPhoto([p('a', null), p('b', undefined), p('c', '')]).map((r) => r.id), ['a', 'b', 'c']);
check('صورة + بدون صورة', distinctByPhoto([p('a', 'x'), p('b', null), p('c', 'x')]).map((r) => r.id), ['a', 'b']);
check('الحد الأقصى بيقصر الصف', distinctByPhoto([p('a', '1'), p('b', '2'), p('c', '3')], 2).map((r) => r.id), ['a', 'b']);
check('مسافات حوالين الرابط مش بتفرق', distinctByPhoto([p('a', ' x '), p('b', 'x')]).map((r) => r.id), ['a']);
check('صف فاضي', distinctByPhoto([]), []);

if (failed > 0) {
  console.error(`\n${failed} فحص فشل`);
  process.exit(1);
}
console.log('\nكل الفحوص نجحت');
