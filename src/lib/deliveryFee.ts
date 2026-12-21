import { supabase } from './supabase';

export type ShopFees = {
  /** سعر التوصيل لكل محل بالجنيه (سنتات) — من مسافة العميل للمحل. */
  fees: Map<string, number>;
  /** المدى التقديري لما عنوان العميل مش معروف. */
  range: { min: number; max: number } | null;
};

type Raw = { fees?: Record<string, number> | null; range?: { min_cents: number; max_cents: number } | null };

/**
 * سعر التوصيل لكل محل من نقطة العميل — **من نفس دالة التسعير** اللي السلة
 * بتستخدمها (`delivery_fee_cents`)، مش معادلة تانية في الكلاينت.
 *
 * النقطة معروفة: رقم لكل محل. مش معروفة: مدى تقديري (أرخص وأغلى في النطاق).
 */
export async function shopDeliveryFees(
  lat: number | null,
  lng: number | null,
  shopIds: string[],
): Promise<ShopFees> {
  const { data, error } = await supabase.rpc('shop_delivery_fees', {
    p_lat: lat,
    p_lng: lng,
    p_shop_ids: shopIds,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Raw;
  const fees = new Map<string, number>(
    Object.entries(raw.fees ?? {}).filter(([, value]) => typeof value === 'number'),
  );
  const range = raw.range ? { min: raw.range.min_cents, max: raw.range.max_cents } : null;
  return { fees, range };
}
