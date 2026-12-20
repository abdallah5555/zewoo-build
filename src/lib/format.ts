let LANG: 'en' | 'ar' = 'en';

/** Set by the language provider so money, distance and dates read in the same language as the screen. */
export function setFormatLang(lang: 'en' | 'ar') {
  LANG = lang;
}

/** The language the app is set to right now, for text built outside a component. */
export function currentLang(): 'en' | 'ar' {
  return LANG;
}

/**
 * Money is stored in piasters (1 EGP = 100). Show it in EGP.
 * In Arabic the amount and its unit are wrapped in an RTL embedding, so the
 * number sits first in reading order and the unit follows it, even inside a
 * line that is otherwise left to right.
 */
/**
 * الأرقام في الواجهة كلها لاتينية (٠١٢ → 012).
 *
 * ليه: العميل بيكتب «أرز ٥ كيلو» بأرقام عربية، والسعر بيتكتب 65 لاتيني — نفس
 * الكارت بقى فيه رقمين بشكلين. الشكل الموحّد لاتيني، والتحويل بيحصل وقت العرض
 * بس، فبيانات المحل ما بتتغيّرش.
 */
export function latinDigits(value: string | null | undefined): string {
  if (!value) return value ?? '';
  return value.replace(/[٠-٩۰-۹]/g, (digit) => {
    const arabic = '٠١٢٣٤٥٦٧٨٩';
    const persian = '۰۱۲۳۴۵۶۷۸۹';
    const index = arabic.indexOf(digit);
    return String(index >= 0 ? index : persian.indexOf(digit));
  });
}

export function egp(cents: number | null | undefined): string {
  const value = (cents ?? 0) / 100;
  const text = Number.isInteger(value) ? String(value) : value.toFixed(2);
  if (LANG === 'ar') return `\u202B${text} جنيه\u202C`;
  return `${text} EGP`;
}

/** The app's own shorthand for "how much", used on buttons. */
/** رقم بالمصري جوه جملة عربي، من غير علامات العزل ‫ ‬.
 *  العلامات دي بتكسر تشكيل الكلام لما الرقم يبقى في نص جملة، وطلّعت
 *  «و280g جنيه» على شاشة فلوس المحل. */
export function egpInline(cents: number | null | undefined): string {
  const value = (cents ?? 0) / 100;
  const text = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return LANG === 'ar' ? `${text} جنيه` : `${text} EGP`;
}

export function egpShort(cents: number | null | undefined): string {
  return egp(cents);
}

/** Keeps a phone number or code in left-to-right order inside an Arabic line. */
export function ltrText(value: string): string {
  return `\u2066${value}\u2069`;
}

/**
 * كود الأوردر كوحدة واحدة من الشمال لليمين: «#PY2X» مش «PY2X#». علامة # محايدة،
 * ففي سطر عربي بتاخد اتجاه السطر وتقف على الناحية الغلابة من الكود. العزل بيخليها
 * ملزوقة في الكود. أي شاشة بتطبع كود لازم تعدي من هنا بدل ما تكتب #{code} بنفسها.
 */
export function orderCode(code: string | null | undefined, fallback = '—'): string {
  const value = (code ?? '').trim();
  return value ? ltrText(`#${value}`) : fallback;
}

export function km(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  if (LANG === 'ar') return `\u202B${n.toFixed(1)} كم\u202C`;
  return `${n.toFixed(1)} km`;
}

/**
 * بُعد المندوب عن نقطة الاستلام. مش معروف ≠ صفر: الصفر بيقول «جنبك» وهو
 * ممكن يبقى بعيد ٥ كم، فنكتب «المسافة مش معروفة» بدل رقم غلط.
 */
export function kmFromCourier(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return LANG === 'ar' ? 'المسافة مش معروفة' : 'Distance unknown';
  }
  const n = Number(value);
  if (!Number.isFinite(n)) return LANG === 'ar' ? 'المسافة مش معروفة' : 'Distance unknown';
  return km(n);
}

export function clock(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function dayTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const months =
    LANG === 'ar'
      ? ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
      : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]} · ${clock(iso)}`;
}

/**
 * أغلى سعر مسموح لصنف: ١٠٠ ألف جنيه. أي رقم أكبر مش حالة حقيقية، وبيعدي حد
 * عمود integer في قاعدة البيانات فالسيرفر بيرفضه برسالة إنجليزي.
 */
export const MAX_PRICE_CENTS = 10_000_000;

/** ٥٠ (عربي) و ۵۰ (فارسي) بتبقى 50 — من غير كده الخانة بتتحسب فاضية. */
function asciiDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** "12.50" -> 1250. Anything unreadable becomes 0. */
export function egpToCents(text: string): number {
  const cleaned = asciiDigits(text).replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  return Math.round(Number(cleaned) * 100);
}

export type PriceProblem = 'empty' | 'notNumber' | 'tooLarge' | null;

/**
 * إيه الغلط في خانة السعر، لو فيه. الشاشة بتقول الجملة تحت الخانة والقيمة
 * بتفضل مكانها، عشان محدش يشوف رسالة قاعدة بيانات على خانة سعر.
 */
export function priceProblem(text: string): PriceProblem {
  const raw = asciiDigits(text ?? '').replace(/[,\s]/g, '').trim();
  if (!raw) return 'empty';
  // أرقام وجنيه بس: أي حرف تاني معناه إن اللي اتكتب مش سعر.
  if (!/^[0-9]+([.][0-9]{1,2})?$/.test(raw)) return 'notNumber';
  const cents = egpToCents(raw);
  if (cents <= 0) return 'notNumber';
  if (cents > MAX_PRICE_CENTS) return 'tooLarge';
  return null;
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);
}

export const ORDER_STATUS: Record<string, string> = {
  placed: 'Placed',
  confirmed: 'Confirmed by every shop',
  ready: 'Ready for a courier',
  assigned: 'Courier assigned',
  picking_up: 'Courier picking up',
  delivering: 'On the way',
  delivered: 'Delivered',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export const SHOP_STATUS: Record<string, string> = {
  pending: 'Waiting for the shop',
  accepted: 'Accepted',
  preparing: 'Being prepared',
  ready: 'Ready for pickup',
  rejected: 'Rejected',
  dropped: 'Removed from the order',
};
