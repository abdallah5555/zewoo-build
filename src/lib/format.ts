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

/** "12.50" -> 1250. Anything unreadable becomes 0. */
export function egpToCents(text: string): number {
  const cleaned = text.replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  return Math.round(Number(cleaned) * 100);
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
// ota-publish trigger: تعليق بس، مفيش تغيير سلوك.
// ota trigger 2: تعليق بس.
