import { supabase } from './supabase';
import type { Product, Shop } from './shops';

/** مطبخ بيتي ولا مطعم. الأكل البيتي بيتعرض مع المطاعم بنفس الترتيب، بلافتة. */
export function isHomeKitchen(shop: Pick<Shop, 'seller_kind'> | null | undefined): boolean {
  return shop?.seller_kind === 'home_kitchen';
}

/** «حاجات من البيت»: منتجات مش أكل. شروط الشهادة الصحية مش بتخصها. */
export function isHomeGoods(shop: Pick<Shop, 'seller_kind'> | null | undefined): boolean {
  return shop?.seller_kind === 'home_goods';
}

/** يوم النهاردة بالتوقيت المحلي، بالشكل اللي العمود day بيقبله. */
export function todayKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const WEEKDAYS = ['الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function cookDaysText(days: number[] | null | undefined): string {
  if (!days || days.length === 0 || days.length === 7) return 'بتطبخ كل يوم';
  return `بتطبخ: ${days.slice().sort((a, b) => a - b).map((day) => WEEKDAYS[day] ?? '').filter(Boolean).join(' · ')}`;
}

/** أقرب يوم جاي بتتطبخ فيه الأكلة، بكلام الناس. */
export function nextCookingDay(days: number[] | null | undefined, now: Date = new Date()): string | null {
  if (!days || days.length === 0 || days.length === 7) return null;
  const today = now.getDay();
  for (let step = 1; step <= 7; step += 1) {
    const day = (today + step) % 7;
    if (days.includes(day)) return step === 1 ? 'بكره' : WEEKDAYS[day];
  }
  return null;
}

/** نسبة عمولة أكل البيتي اللي المنصة بتاخدها — من `app_settings` عن طريق RPC، مش محسوبة في الشاشة. */
export type HomeFoodRate = { bps: number; wallet_open: boolean };

export async function homeFoodRate(): Promise<HomeFoodRate | null> {
  const { data, error } = await supabase.rpc('home_food_rate');
  if (error) return null;
  return (data ?? null) as HomeFoodRate | null;
}

export type DayRow = { product_id: string; day: string; qty_total: number; qty_sold: number; closed: boolean };

/** صفوف النهاردة بس: الكمية بتاعة كل يوم في صف لوحده، فمفيش عدّاد بيتصفّر. */
export async function todayRows(productIds: string[], now: Date = new Date()): Promise<Record<string, DayRow>> {
  if (productIds.length === 0) return {};
  const { data, error } = await supabase
    .from('product_days')
    .select('product_id, day, qty_total, qty_sold, closed')
    .in('product_id', productIds)
    .eq('day', todayKey(now));
  if (error) return {};
  return Object.fromEntries(((data ?? []) as DayRow[]).map((row) => [row.product_id, row]));
}

/**
 * كتابة صف النهاردة لمطبخ بيتي: العدد اللي بتطبخه أو إنها قافلة الأكلة.
 * qty_sold مش بيتكتب من هنا (الصلاحية على العمود مقفولة للكلاينت)، والقاعدة
 * بترفض أي عدد أقل من اللي اتباع خلاص.
 */
export async function saveTodayRow(
  productId: string,
  patch: { qtyTotal?: number; closed?: boolean },
  now: Date = new Date(),
): Promise<void> {
  const day = todayKey(now);
  const values: Record<string, unknown> = {};
  if (patch.qtyTotal !== undefined) values.qty_total = Math.max(0, Math.trunc(patch.qtyTotal));
  if (patch.closed !== undefined) values.closed = patch.closed;
  if (Object.keys(values).length === 0) return;
  // upsert واحد بيتحوّل لـINSERT ... ON CONFLICT DO UPDATE، وده بيحتاج صلاحية
  // UPDATE على الجدول كله. الجرانت هنا على الأعمدة بس (qty_total, closed)،
  // فالسيرفر كان بيرفض بـ«permission denied for table product_days» والعدّاد
  // ما بيتحفظش. بنقرا الصف الأول: موجود نعدّله، مش موجود نضيفه.
  const { data: existing, error: readError } = await supabase
    .from('product_days')
    .select('product_id')
    .eq('product_id', productId)
    .eq('day', day)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  const { error } = existing
    ? await supabase.from('product_days').update(values).eq('product_id', productId).eq('day', day)
    : await supabase.from('product_days').insert({ product_id: productId, day, ...values });
  if (error) throw new Error(error.message);
}

export type MealState = {
  orderable: boolean;
  /** سطر واحد بيقول حال الأكلة النهاردة، أو null لو مفيش حاجة تتقال. */
  line: string | null;
  tone: 'ok' | 'warn' | 'danger' | null;
};

/**
 * حال الأكلة عند مطبخ بيتي. أربع حالات بس، وكلها من بيانات حقيقية:
 * النهاردة وفاضل، النهاردة وخلص، النهاردة ومقفولة، ومش النهاردة.
 * «مش النهاردة» بتسيب الأكلة على الصفحة — الشاشة بتقول امتى ترجع، مش بتخفيها.
 */
export function mealState(
  product: Product,
  row: DayRow | undefined,
  shopOpen: boolean,
  now: Date = new Date(),
): MealState {
  const cooksToday = !product.cook_days || product.cook_days.length === 0 || product.cook_days.includes(now.getDay());
  if (!cooksToday) {
    const back = nextCookingDay(product.cook_days, now);
    return { orderable: false, line: back ? `مش النهاردة · بترجع ${back}` : 'مش النهاردة', tone: 'warn' };
  }
  // «خلص النهاردة» هي الجملة اللي العميل بيفهمها. «قافلة» كلام الطبّاخة عن
  // شغلها، مش كلام العميل عن الأكل اللي بيدور عليه.
  if (row?.closed) return { orderable: false, line: 'خلص النهاردة', tone: 'warn' };
  if (row && row.qty_total > 0) {
    const left = Math.max(0, row.qty_total - row.qty_sold);
    if (left === 0) return { orderable: false, line: `خلصت النهاردة · ${row.qty_total} من ${row.qty_total}`, tone: 'danger' };
    return { orderable: shopOpen, line: `فاضل ${left} من ${row.qty_total} النهاردة`, tone: left <= 2 ? 'warn' : 'ok' };
  }
  return { orderable: shopOpen, line: null, tone: null };
}
