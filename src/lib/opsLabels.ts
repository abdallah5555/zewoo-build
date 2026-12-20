// أسماء الحالات والحركات بالعربي لشاشات الإدارة.
// القيم اللي بتيجي من الداتابيز إنجليزي، والشاشة بتعرض العربي بس.
// أي قيمة مش موجودة هنا بتظهر باسم عام عربي، مش بالكود الإنجليزي.

export const ORDER_STATUS: Record<string, string> = {
  placed: 'اتعمل',
  confirmed: 'اتأكد',
  ready: 'جاهز',
  assigned: 'مع مندوب',
  picking_up: 'بيستلم',
  delivering: 'في الطريق',
  delivered: 'اتسلّم',
  cancelled: 'اتلغى',
  failed: 'فشل',
};

export const SHOP_STATUS: Record<string, string> = {
  pending: 'مستني رد المحل',
  accepted: 'اتقبل',
  preparing: 'بيتحضّر',
  ready: 'جاهز',
  rejected: 'اترفض',
  dropped: 'اتشال',
};

export const PAY_STATUS: Record<string, string> = {
  unpaid: 'متسددش',
  cash_paid_to_shop: 'مدفوع للمحل كاش',
  cash_collected: 'اتحصّل من العميل',
  transfer_claimed: 'التحويل اتقال',
  transfer_confirmed: 'التحويل اتأكد',
  refunded: 'اترجّع',
  open: 'مفتوح',
  settled: 'اتقفل',
};

export const METHOD: Record<string, string> = { cash: 'كاش', wallet: 'محفظة', card: 'كارت' };

export const LEDGER_KIND: Record<string, string> = {
  courier_paid_shop: 'المندوب دفع للمحل',
  courier_collected_customer: 'المندوب حصّل من العميل',
  courier_collected_delivery: 'أجرة التوصيل اتلمت',
  courier_delivery_earning: 'أرباح مندوب',
  shop_owed_courier: 'المحل مدين للمندوب',
  refund: 'استرداد',
};

/**
 * أسباب «محتاج تدخّل» بتيجي من السيرفر أحيانًا كود إنجليزي
 * (`customer_wont_give_code`) وأحيانًا جملة عربية جاهزة. اللي بيتعرض على
 * شاشة المكتب لازم يبقى عربي في الحالتين — الكود الإنجليزي مكانه الكود مش
 * الشاشة. أي كود جديد ما لوش ترجمة بيتعرض زي ما هو، وده بيبان في التست
 * بدل ما يعدّي صامت.
 */
export const HELP_REASON: Record<string, string> = {
  customer_wont_pay: 'العميل مش عايز يدفع أو يرفع كود التسليم',
  customer_wont_give_code: 'العميل مش بيرفع كود التسليم',
  customer_unreachable: 'العميل مش بيرد',
  customer_absent: 'العميل مش موجود في العنوان',
  address_wrong: 'العنوان غلط أو مش واضح',
  courier_cant_reach: 'المندوب مش قادر يوصل',
  shop_closed: 'المحل قافل',
  shop_unreachable: 'المحل مش بيرد',
};

/** نص السبب اللي يتقال للمكتب: ترجمة للكود، والجملة العربية بتعدّي زي ما هي. */
export function helpReasonLabel(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  return HELP_REASON[value] ?? value;
}

export const EVENT: Record<string, string> = {
  order_placed: 'الأوردر اتعمل',
  order_confirmed: 'المحل قبل الأوردر',
  order_ready: 'الأوردر جاهز للمندوب',
  order_assigned: 'الأوردر اتسند لمندوب',
  order_delivered: 'الأوردر اتسلّم',
  order_cancelled: 'الأوردر اتلغى',
  shop_accepted: 'المحل قبل',
  shop_preparing: 'المحل بيحضّر',
  shop_ready: 'المحل جهّز',
  shop_rejected: 'المحل رفض',
  shop_dropped: 'المحل اتشال من الأوردر',
  shop_picked_up: 'المندوب استلم من المحل',
  courier_took_order: 'المندوب خد الأوردر',
  needs_help: 'محتاج مساعدة',
  courier_needs_help: 'المندوب طلب تدخّل وهو على الباب',
  needs_help_cleared: 'التدخّل اتقفل',
  transfer_claimed: 'العميل قال إنه حوّل',
  transfer_confirmed: 'التحويل اتأكد',
  cash_collected: 'الكاش اتلم',
  delivery_fee_collected: 'أجرة التوصيل اتلمت',
  payment_refund_recorded: 'الاسترداد اتسجل',
  refunded: 'اترجّع',
};

export const VEHICLE: Record<string, string> = {
  motorcycle: 'موتوسيكل',
  bicycle: 'عجلة',
  car: 'عربية',
  van: 'فان',
  truck: 'نقل',
};

export const REVIEW: Record<string, string> = {
  draft: 'مسودة',
  pending: 'مستني المراجعة',
  approved: 'اتقبل',
  rejected: 'اترفض',
};

// بندور على القيمة زي ما هي وبالحروف الصغيرة، ولو مش موجودة بنرجع كلمة عربية عامة.
export function label(map: Record<string, string>, value: unknown, fallback = 'غير معروف'): string {
  if (value === null || value === undefined || value === '') return '—';
  const key = String(value);
  return map[key] ?? map[key.toLowerCase()] ?? fallback;
}

/**
 * حالة رسالة واتساب: "accepted" معناها إن واتساب خد الرسالة، مش إنها وصلت.
 * بنقول "بيتبعت…" لحد ما يجي تأكيد التسليم، وبعدها بس بنقول اتبعتت أو فشلت.
 */
export const MESSAGE_STATUS: Record<string, string> = {
  accepted: 'بيتبعت…',
  sent: 'اتبعتت',
  delivered: 'وصلت للموبايل',
  read: 'اتقرت',
  failed: 'مش اتبعتت',
};
