import { supabase } from './supabase';

/**
 * مواعيد عمل المحل. الجدول والمنطق على السيرفر من 0217:
 *   shop_hours(shop_id, weekday, is_closed, opens_at, closes_at)
 *   _shop_open_now()  — هل المحل جوه مواعيده دلوقتي (بتوقيت القاهرة)
 *   order_shops_hours_guard — بيرفض الأوردرات الجديدة بره المواعيد
 *
 * قاعدة مهمة: **مفيش صفوف = المحل مفتوح دايماً**. عشان كده «مسح المواعيد»
 * عملية صحيحة ومقصودة، مش حالة ناقصة.
 *
 * و«مفتوح دلوقتي» بيتحسب بالسيرفر (shop_open_now من 0249) مش بحساب في الواجهة:
 * أي حساب هنا ممكن يختلف عن اللي الحارس بيطبّقه، وساعتها المحل يشوف «مفتوح»
 * والطلبات بتترفض.
 */

/** weekday بنفس اتفاق Postgres: ٠ = الأحد … ٦ = السبت. */
export type DayHours = {
  weekday: number;
  is_closed: boolean;
  /** 'HH:MM' أو null لو مقفول. */
  opens_at: string | null;
  closes_at: string | null;
};

/** ترتيب العرض: الأسبوع المصري بيبدأ السبت. الترتيب شغل عرض مش شغل داتا. */
export const WEEK_ORDER: { weekday: number; ar: string; en: string }[] = [
  { weekday: 6, ar: 'السبت', en: 'Saturday' },
  { weekday: 0, ar: 'الأحد', en: 'Sunday' },
  { weekday: 1, ar: 'الاثنين', en: 'Monday' },
  { weekday: 2, ar: 'الثلاثاء', en: 'Tuesday' },
  { weekday: 3, ar: 'الأربعاء', en: 'Wednesday' },
  { weekday: 4, ar: 'الخميس', en: 'Thursday' },
  { weekday: 5, ar: 'الجمعة', en: 'Friday' },
];

/** 'HH:MM:SS' من السيرفر → 'HH:MM' للعرض، والعكس عند الحفظ. */
export function shortTime(value: string | null | undefined): string {
  if (!value) return '';
  return value.slice(0, 5);
}

/** '9:5' و'09:05' و'09:05:00' كلهم مقبولين، والنتيجة 'HH:MM' أو null. */
export function parseTime(raw: string): string | null {
  const text = (raw ?? '').trim();
  const hit = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!hit) return null;
  const hours = Number(hit[1]);
  const minutes = Number(hit[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export type HoursProblem = 'time' | 'same' | null;

/**
 * فحص قبل الحفظ. المواعيد اللي بتعدّي نص الليل مسموحة (المحل يقفل ٢ بعد
 * الفجر) — مفيش فحص «closes بعد opens».
 */
export function hoursProblem(day: DayHours): HoursProblem {
  if (day.is_closed) return null;
  const opens = parseTime(day.opens_at ?? '');
  const closes = parseTime(day.closes_at ?? '');
  if (!opens || !closes) return 'time';
  if (opens === closes) return 'same';
  return null;
}

export async function myShopHours(shopId: string): Promise<DayHours[]> {
  const { data, error } = await supabase
    .from('shop_hours')
    .select('weekday, is_closed, opens_at, closes_at')
    .eq('shop_id', shopId);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as DayHours[];
  return rows.map((row) => ({
    weekday: row.weekday,
    is_closed: row.is_closed,
    opens_at: shortTime(row.opens_at) || null,
    closes_at: shortTime(row.closes_at) || null,
  }));
}

/** بيحفظ الأيام المفتوحة بس، وبيمسح صفوف الأيام المقفولة/الفاضية. */
export async function saveShopHours(shopId: string, days: DayHours[]): Promise<void> {
  const open = days.filter((day) => !day.is_closed && parseTime(day.opens_at ?? '') && parseTime(day.closes_at ?? ''));
  const closedWeekdays = days.filter((day) => !open.some((row) => row.weekday === day.weekday)).map((day) => day.weekday);

  const payload = open.map((day) => ({
    shop_id: shopId,
    weekday: day.weekday,
    is_closed: false,
    opens_at: parseTime(day.opens_at ?? '') as string,
    closes_at: parseTime(day.closes_at ?? '') as string,
  }));

  if (payload.length > 0) {
    const { error } = await supabase.from('shop_hours').upsert(payload, { onConflict: 'shop_id,weekday' });
    if (error) throw new Error(error.message);
  }
  if (closedWeekdays.length > 0) {
    const { error } = await supabase.from('shop_hours').delete().eq('shop_id', shopId).in('weekday', closedWeekdays);
    if (error) throw new Error(error.message);
  }
}

/** بياخد كل صفوف المحل — «مسح المواعيد» = رجوع لقاعدة «مفتوح دايماً». */
export async function clearShopHours(shopId: string): Promise<void> {
  const { error } = await supabase.from('shop_hours').delete().eq('shop_id', shopId);
  if (error) throw new Error(error.message);
}

/**
 * نفس حساب الحارس بالظبط، من السيرفر. بيرجّع `null` لما السيرفر ما يردّش حالة
 * معروفة — وده **مش** «مقفول».
 *
 * ليه: قبل كده `data === true` كانت بتحوّل أي رد مش `true` (بما فيه `null`)
 * لـ«مقفول». يعني عطل واحد في الدالة كان بيقفل كل المحلات في التطبيق في نفس
 * اللحظة، والعميل يشوف «مقفول دلوقتي» على محل شغال. «مش عارف» تفضل «مش عارف»،
 * والسيرفر لسه بيرفض الأوردر بـ`SHOP_CLOSED_NOW` لما يعرف فعلًا إنه مقفول.
 */
export async function shopOpenNow(shopId: string): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('shop_open_now', { p_shop_id: shopId });
  if (error) throw new Error(error.message);
  if (data === null || data === undefined) return null;
  return data === true;
}

/**
 * شارة «مفتوح/مقفول» للعميل. المصدر الوحيد هو `shops_open_now` (اللي بيقرا
 * المواعيد والاستثناء والقفل اليدوي كلهم). عمود `shops.is_open` مبيتقريش هنا
 * خالص: المحل اللي قافل بمواعيده العمود فيه لسه true، فكانت الشارة بتقول
 * «مفتوح» والطلب بيترفض بعدها.
 * `undefined` معناها «مش عارف» — بتطلع «—» مش «مقفول».
 */
export function openBadge(
  openNow: boolean | undefined,
  t: (key: 'open') => string,
): { label: string; tone: 'ok' | 'danger' | 'warn' } {
  if (openNow === true) return { label: t('open'), tone: 'ok' };
  if (openNow === false) return { label: 'مقفول دلوقتي', tone: 'danger' };
  return { label: '—', tone: 'warn' };
}

/**
 * «افتح النهاردة»: بيتجاهل مواعيد النهاردة لحد آخر اليوم (open_override_on).
 * الدالة على السيرفر بتتحقق من العضوية وبتحدد التاريخ بتوقيت القاهرة.
 */
export async function openShopToday(shopId: string): Promise<void> {
  const { error } = await supabase.rpc('open_shop_today', { p_shop_id: shopId });
  if (error) throw new Error(error.message);
}

/**
 * حالة «مفتوح دلوقتي» لمجموعة محلات في نداء واحد. القايمة الرئيسية والبحث
 * بيعرضوا عشرات المحلات، ونداء لكل واحد معناه عشرات الرحلات وأول فشل يقلب
 * الشاشة «مش عارف» عن الكل. فشل القراية = خريطة فاضية (يعني «مش عارف» لكل
 * محل)، مش «مفتوح».
 */
export async function shopsOpenNow(ids: string[]): Promise<Map<string, boolean>> {
  const unique = [...new Set(ids.filter((id) => !!id))];
  if (unique.length === 0) return new Map();
  const { data, error } = await supabase.rpc('shops_open_now', { p_ids: unique });
  if (error) return new Map();
  const rows = (data ?? []) as { shop_id: string; open_now: boolean | null }[];
  // صف بحالة `null` معناه «مش عارف»، مش «مقفول»: بنسيبه بره الخريطة عشان الشارة
  // تطلع «—» مش «مقفول دلوقتي». نفس قاعدة صفحة المحل.
  return new Map(
    rows.filter((row) => row.open_now === true || row.open_now === false).map((row) => [row.shop_id, row.open_now === true]),
  );
}

/** حالة المحل الكاملة من السيرفر — المصدر الوحيد اللي كل الشاشات بتقرا منه. */
export type ShopOpenState = {
  shop_id: string;
  state: 'open' | 'closed_manual' | 'closed_today' | 'closed_before_hours' | 'closed_after_hours' | 'no_hours';
  is_open: boolean;
  is_open_column: boolean;
  has_hours: boolean;
  override_on: string | null;
  override_today: boolean;
  day: string;
  at: string;
  today_is_closed: boolean;
  opens_at: string | null;
  closes_at: string | null;
};

/**
 * الحاسبة الوحيدة لحالة المحل. صفحة المحل وشاشة المواعيد وشاشة العميل كلهم
 * بيسألوا الدالة دي؛ اللي بيختلف هو النص اللي بيتعرض، مش الحالة. قبل كده
 * صفحة المحل كانت بتقرا `is_open` وشاشة المواعيد كانت بتقرا المواعيد بس،
 * فصاحب المحل كان بيشوف «مقفول بإيدك» و«مفتوح دلوقتي» في نفس اللحظة.
 */
export async function shopOpenState(shopId: string): Promise<ShopOpenState | null> {
  const { data, error } = await supabase.rpc('shop_open_state', { p_shop_id: shopId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  return data as ShopOpenState;
}

/** «رجّع لمواعيدك»: بتمسح استثناء «افتح النهاردة» والمحل يرجع لمواعيده. */
export async function shopBackToHours(shopId: string): Promise<void> {
  const { error } = await supabase.rpc('shop_back_to_hours', { p_shop_id: shopId });
  if (error) throw new Error(error.message);
}
