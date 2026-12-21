import { View } from 'react-native';

import { Icon } from './Icon';
import { Text } from './Text';
import { color, money } from '../design/tokens';
import { egp } from '../lib/format';
import type { Product } from '../lib/shops';
import { priceIsFresh, priceText } from '../lib/price';

/** الحاجات اللي بتخلي الصنف يبان عليه إنه مطلوب، كلها من أرقام حقيقية. */
export const SOLD_FAST_UNITS = 10;

export function hasOffer(product: Product): boolean {
  return (
    product.compare_price_cents !== null &&
    product.compare_price_cents !== undefined &&
    product.compare_price_cents > product.price_cents
  );
}

export function isLowStock(product: Product): boolean {
  return (
    product.stock_qty !== null &&
    product.stock_qty !== undefined &&
    product.stock_qty <= (product.low_stock_threshold ?? 0)
  );
}

export function isSellingFast(sold: number | undefined): boolean {
  return (sold ?? 0) >= SOLD_FAST_UNITS;
}

/** السعر: لو فيه عرض، القديم مشطوب والجديد بلون العرض. */
export function ProductPrice({ product, size = 14 }: { product: Product; size?: number }) {
  // السعر يظهر بس لو المحل لمسه في آخر ١٤ يوم؛ غير كده «السعر عند المحل»
  // (قرار عبدالله ٢١ ديسمبر). نفس المنطق في كل مكان بيوري سعر للعميل.
  const fresh = priceIsFresh(product);
  if (!fresh || !hasOffer(product)) {
    return (
      <Text style={{ fontSize: size, fontWeight: '800', color: fresh ? color.ink : color.muted }}>
        {priceText(product)}
      </Text>
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text style={{ fontSize: size, fontWeight: '800', color: color.primaryDark }}>{priceText(product)}</Text>
      <Text
        style={{
          fontSize: size - 1,
          fontWeight: '700',
          color: color.muted,
          textDecorationLine: 'line-through',
          textDecorationColor: color.muted,
        }}>
        {egp(product.compare_price_cents as number)}
      </Text>
    </View>
  );
}

/** الشارات: عرض، قرب يخلص، بيتسحب كتير. */
export function ProductBadges({ product, sold }: { product: Product; sold?: number }) {
  const badges: { label: string; bg: string; fg: string }[] = [];
  if (hasOffer(product)) {
    const off = Math.round((1 - product.price_cents / (product.compare_price_cents as number)) * 100);
    badges.push({ label: `عرض · وفّر ${off}٪`, bg: color.primary, fg: color.bg });
  }
  if (isLowStock(product)) {
    badges.push({ label: 'قرب يخلص', bg: color.warnSoft, fg: color.warn });
  }
  if (isSellingFast(sold)) {
    badges.push({ label: 'بيتسحب كتير', bg: color.successSoft, fg: color.success });
  }
  if (badges.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {badges.map((badge) => (
        <View key={badge.label} style={{ backgroundColor: badge.bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 }}>
          <Text style={{ fontSize: 10.5, fontWeight: '800', color: badge.fg }}>{badge.label}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * بلاطة الصنف لما مفيش صورة: رمز صورة صغير على لون البراند.
 * كان بيترسم أول حرف من الاسم بحجم كبير، فقايمة أصناف من غير صور بتبقى صف
 * حروف ضخمة («ك»، «ط») وده بيقرا كأن التطبيق مش مظبوط، مش كأن الصنف مالوش صورة.
 */
export function ProductTile({ product, size = 56 }: { product: Product; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.22),
        backgroundColor: color.primarySoft,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <Icon name="image" size={Math.round(size * 0.42)} color={color.primaryDark} stroke={1.7} />
    </View>
  );
}
