// حالات شاشة العميل اللي بتتقرر من البيانات — دوال صافية عشان تتفحص من غير
// رندر ولا داتابيز. العيب اللي اتصلح هنا كان بيظهر في الشاشة نفسها: لافتة
// «المندوب مش قادر يوصلك» على طلب لسه عند المحل، وعلى طلب اتسلّم.

/** الحالات اللي خلصت: مفيش حاجة بتتحرك، فمفيش لافتة دعم تتقال للعميل. */
export const ENDED_STATUSES = ['delivered', 'cancelled', 'failed'] as const;

/** الحالات اللي فيها مندوب فعلًا مسؤول عن التوصيل. */
const COURIER_STAGES = ['assigned', 'picking_up', 'delivering'];

export type HelpBannerInput = {
  status: string;
  /** needs_help من الطلب: الأوبس شايفاه محتاج تدخّل. */
  needsHelp: boolean | null | undefined;
  /** فيه مندوب متعيّن على الطلب. */
  hasCourier: boolean;
  /** حاجة من المحلات اتاخدت (المندوب استلم). */
  pickedUp: boolean;
};

/**
 * نص لافتة المساعدة، أو null لما مفيش لافتة أصلًا.
 *
 * ١. الطلب اللي خلص (اتسلّم/اتلغى/فشل) مالوش لافتة خالص.
 * ٢. لو الطلب لسه عند المحل ومفيش مندوب، المشكلة مش في التوصيل — الكلام
 *    عن «المندوب مش قادر يوصلك» كان بيقول للعميل حاجة مش حقيقية.
 */
export function customerHelpBanner(input: HelpBannerInput): string | null {
  if (!input.needsHelp) return null;
  if ((ENDED_STATUSES as readonly string[]).includes(input.status)) return null;
  const courierInvolved = input.hasCourier || input.pickedUp || COURIER_STAGES.includes(input.status);
  if (courierInvolved) {
    return 'المندوب مش قادر يوصلك دلوقتي، بنحاول نحلها. الطلب لسه شغال ومحدش لغاه.';
  }
  return 'الطلب واخد وقت أطول من المعتاد وحد بيراجعه. لسه شغال ومحدش لغاه.';
}

export type HomeEmpty = { title: string; cta: 'address' | null };

/**
 * الحالة الفاضية في الرئيسية. العميل اللي لسه محددش عنوانه أول حاجة لازم
 * يشوفها دعوة يحدد عنوانه — مش «مفيش محلات في منطقتك» وهي مشكلة عنوان.
 */
export function homeEmptyState(input: { hasAddress: boolean }): HomeEmpty {
  if (!input.hasAddress) {
    return { title: 'حدّد عنوانك عشان نشوف المحلات اللي توصلك.', cta: 'address' };
  }
  // العميل الحقيقي مش بيشوف المحلات التجريبية، فممكن يفتح التطبيق ويلاقي
  // الدنيا فاضية. الرسالة لازم تقول إيه اللي بيحصل وإمتى هيلاقي حاجة،
  // مش «فاضية» وخلاص — وعنده زرار «كلّمنا» تحت في الشاشة لو عايز يسأل.
  return {
    title: 'مفيش محلات في منطقتك لسه. إحنا بنضيف أول المحلات دلوقتي، وأول ما محل قريب منك يفتح هتلاقيه هنا.',
    cta: null,
  };
}
