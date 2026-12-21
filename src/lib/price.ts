import { egp } from './format';

/** بعد كام يوم السعر بيتقري قديم ومش بيتعرض. قرار عبدالله ٢١ ديسمبر. */
export const PRICE_FRESH_DAYS = 14;

/** «السعر عند المحل» بدل رقم مش موثوق. */
export const PRICE_ASK_SHOP = 'السعر عند المحل';

type Priced = { price_cents: number; price_updated_at?: string | null };

/**
 * هل المحل لمس السعر في آخر ١٤ يوم؟
 *
 * `price_updated_at` بيتحرك لما `price_cents` يتغير بس (تريجر 0393) — مش مع
 * أي تعديل على الصنف. مفيش ختم = مفيش دليل إن السعر حالي، فبنقول «السعر عند
 * المحل» بدل ما نعرض رقم ممكن يكون من ٣ شهور.
 */
export function priceIsFresh(product: Priced, now = Date.now()): boolean {
  const stamp = product.price_updated_at;
  if (!stamp) return false;
  const at = Date.parse(stamp);
  if (Number.isNaN(at)) return false;
  return now - at <= PRICE_FRESH_DAYS * 24 * 60 * 60 * 1000;
}

/** السعر اللي يتكتب على الشاشة: الرقم لو حالي، وإلا «السعر عند المحل». */
export function priceText(product: Priced, now = Date.now()): string {
  return priceIsFresh(product, now) ? egp(product.price_cents) : PRICE_ASK_SHOP;
}
