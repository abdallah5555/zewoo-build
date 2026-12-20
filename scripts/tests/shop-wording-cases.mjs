// كلمة الصورة حسب نوع المحل — من غير متصفح ولا داتابيز.
//
//   node --experimental-strip-types scripts/tests/shop-wording-cases.mjs
//
// اللي الفحوص دي بتمنعه: بائع «حاجات من البيت» يشوف «صوّر الطبق»، أو مطعم
// يشوف «صوّر الحاجة»، أو سلة فيها الاتنين تاخد كلمة نوع واحد منهم.
import {
  photoThing,
  photoThingForShops,
  photoWordKey,
  photoRequiredKey,
  photoButtonKey,
} from '../../src/lib/shopWording.ts';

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

// محل واحد
check('مطعم', photoThing('restaurant'), 'dish');
check('مطبخ بيتي', photoThing('home_kitchen'), 'dish');
check('حاجات من البيت', photoThing('home_goods'), 'goods');
check('نوع مش معروف', photoThing(null), 'order');
check('مفيش محل', photoThing(undefined), 'order');

// سلة
check('سلة مطاعم', photoThingForShops(['restaurant', 'home_kitchen']), 'dish');
check('سلة حاجات', photoThingForShops(['home_goods', 'home_goods']), 'goods');
check('سلة مخلوطة', photoThingForShops(['restaurant', 'home_goods']), 'order');
check('سلة فاضية', photoThingForShops([]), 'order');

// المفاتيح اللي الشاشات بتستخدمها
check('كلمة الطبق', photoWordKey('dish'), 'photoWordDish');
check('كلمة الحاجة', photoWordKey('goods'), 'photoWordGoods');
check('كلمة الطلب', photoWordKey('order'), 'photoWordOrder');
check('مطلوب — مطعم', photoRequiredKey('dish'), 'photoRequiredDish');
check('مطلوب — حاجات', photoRequiredKey('goods'), 'photoRequiredGoods');
check('زرار — حاجات', photoButtonKey('goods'), 'photoButtonGoods');
check('زرار — سلة مخلوطة', photoButtonKey(photoThingForShops(['restaurant', 'home_goods'])), 'photoButtonOrder');

if (failed > 0) {
  console.error(`\n${failed} فحص فشل`);
  process.exit(1);
}
console.log('\nكل الفحوص نجحت');
