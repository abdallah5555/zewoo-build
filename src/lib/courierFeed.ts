// ترتيب سلات المندوب — دالة صافية عشان تتفحص من غير رندر.
//
// المشكلة اللي الملف ده بيحلها: الشاشة كانت بتقول للمندوب إن السلات بتترتب
// بالمسافة، وتوري القايمة من غير إذن موقع. الترتيب كان بيفضل على
// `straight_km` وهو null، فالقايمة كانت بتطلع بترتيب عشوائي والوعد مش حقيقي.

export type FeedBasket = {
  delivery_fee_cents: number;
  straight_km: number | string | null;
  km_from_courier?: number | string | null;
  /** الأوردر بقى جاهز امتى — ده اللي `courier_basket_feed` بيرجّعه فعلاً. */
  ready_at?: string | null;
  placed_at?: string | null;
};

export type FeedSort = 'near' | 'high' | 'cash';

/** فيه مسافة محسوبة للمندوب؟ من غيرها مفيش ترتيب بالأقرب أصلًا. */
export function hasDistance(list: readonly FeedBasket[]): boolean {
  return list.some((basket) => basket.km_from_courier != null);
}

function whenMs(basket: FeedBasket): number {
  // `courier_basket_feed` بيرجّع ready_at، مش placed_at. الاعتماد على
  // placed_at لوحده خلّى الترتيب يطلع زي ما السيرفر بعته (الأقدم الأول)
  // والسطر يقول «الأحدث» — وده اللي اتصلح دلوقتي.
  const raw = basket.ready_at ?? basket.placed_at ?? null;
  const ms = raw ? new Date(raw).getTime() : NaN;
  return Number.isFinite(ms) ? ms : -Infinity;
}

/**
 * ترتيب القايمة:
 * - «الأعلى» أجرًا: دايماً بالأجر.
 * - «قريب»: بالمسافة لو فيه مسافة، وإلا **بالأحدث** — عشان يفضل ترتيب
 *   مفهوم بدل ترتيب عشوائي.
 */
export function sortCourierFeed<T extends FeedBasket>(list: readonly T[], sort: FeedSort, distanceKnown: boolean): T[] {
  const copy = [...list];
  if (sort === 'high') return copy.sort((a, b) => b.delivery_fee_cents - a.delivery_fee_cents);
  if (!distanceKnown) return copy.sort((a, b) => whenMs(b) - whenMs(a));
  return copy.sort((a, b) => Number(a.straight_km) - Number(b.straight_km));
}

/** السطر اللي بيقول الحقيقة للمندوب، أو null لما الترتيب بالمسافة شغال. */
export function distanceNote(distanceKnown: boolean): string | null {
  if (distanceKnown) return null;
  return 'السلات مش مرتّبة بالمسافة — فعّل الموقع عشان تشوف الأقرب ليك.';
}
