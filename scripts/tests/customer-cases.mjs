// حالات شاشة العميل — بتشتغل من غير داتابيز ولا رندر.
//
//   node --experimental-strip-types scripts/tests/customer-cases.mjs
//
// العيوب اللي الفحوص دي بتمنع رجوعها (اتشافت على شاشة العميل 2026-12-20):
//  ١. لافتة «المندوب مش قادر يوصلك» على أوردر لسه عند المحل، وعلى أوردر اتسلّم.
//  ٢. «مفيش محلات في منطقتك» لعميل لسه محدّدش عنوانه.
import { customerHelpBanner, homeEmptyState } from '../../src/lib/customerState.ts';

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

const COURIER = 'المندوب مش قادر يوصلك دلوقتي، بنحاول نحلها. الطلب لسه شغال ومحدش لغاه.';
const SHOP_STAGE = 'الطلب واخد وقت أطول من المعتاد وحد بيراجعه. لسه شغال ومحدش لغاه.';

// ١) أوردر اتسلّم وneeds_help لسه مرفوع: مفيش لافتة خالص.
check(
  'اتسلّم + needs_help = مفيش لافتة',
  customerHelpBanner({ status: 'delivered', needsHelp: true, hasCourier: true, pickedUp: true }),
  null,
);
check(
  'اتلغى + needs_help = مفيش لافتة',
  customerHelpBanner({ status: 'cancelled', needsHelp: true, hasCourier: true, pickedUp: false }),
  null,
);
check(
  'فشل + needs_help = مفيش لافتة',
  customerHelpBanner({ status: 'failed', needsHelp: true, hasCourier: false, pickedUp: false }),
  null,
);

// ٢) أوردر عند المحل (بيتجهّز) ومفيش مندوب: الكلام ما ينسبش حاجة للمندوب.
check(
  'المحل بيجهّز + needs_help = كلام المحل مش المندوب',
  customerHelpBanner({ status: 'confirmed', needsHelp: true, hasCourier: false, pickedUp: false }),
  SHOP_STAGE,
);
check(
  'مستني المحل + needs_help = كلام المحل مش المندوب',
  customerHelpBanner({ status: 'placed', needsHelp: true, hasCourier: false, pickedUp: false }),
  SHOP_STAGE,
);

// ٣) أوردر في إيد مندوب: دي الحالة الوحيدة اللي اللافتة الأصلية تظهر فيها.
check(
  'في الطريق + needs_help = لافتة المندوب',
  customerHelpBanner({ status: 'delivering', needsHelp: true, hasCourier: true, pickedUp: true }),
  COURIER,
);
check(
  'جاهز ومندوب متعيّن + needs_help = لافتة المندوب',
  customerHelpBanner({ status: 'ready', needsHelp: true, hasCourier: true, pickedUp: false }),
  COURIER,
);

// ٤) أوردر سليم: مفيش لافتة أصلًا، حتى لو في مندوب.
check(
  'سليم في الطريق = مفيش لافتة',
  customerHelpBanner({ status: 'delivering', needsHelp: false, hasCourier: true, pickedUp: true }),
  null,
);
check(
  'needs_help = null = مفيش لافتة',
  customerHelpBanner({ status: 'confirmed', needsHelp: null, hasCourier: false, pickedUp: false }),
  null,
);

// ٥) الحالة الفاضية في الرئيسية: عنوان مش متحدّد ≠ مفيش محلات.
check('من غير عنوان = دعوة يحدد عنوانه', homeEmptyState({ hasAddress: false }), {
  title: 'حدّد عنوانك عشان نشوف المحلات اللي توصلك.',
  cta: 'address',
});
check('عنوان متحدّد ومفيش محلات = رسالة المحلات', homeEmptyState({ hasAddress: true }), {
  title: 'مفيش محلات في منطقتك لسه. إحنا بنضيف أول المحلات دلوقتي، وأول ما محل قريب منك يفتح هتلاقيه هنا.',
  cta: null,
});

if (failed > 0) {
  console.error(`\n${failed} فحص فشل`);
  process.exit(1);
}
console.log('\nكل فحوص شاشة العميل عدّت');
