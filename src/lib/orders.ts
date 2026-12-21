import { supabase } from './supabase';
import { currentUserId } from './shops';

export type QuoteItem = {
  product_id: string;
  name: string;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
  note: string | null;
};

export type QuoteShop = {
  shop_id: string;
  position: number;
  name: string;
  logo_url: string | null;
  prep_minutes: number;
  wallet_number: string | null;
  subtotal_cents: number;
  items: QuoteItem[];
};

export type Quote = {
  ok: boolean;
  error?: string;
  zone_id?: string;
  zone_name?: string;
  shops?: QuoteShop[];
  shops_count?: number;
  max_shops_per_order?: number;
  max_cash_basket_cents?: number;
  straight_km?: number;
  max_route_km?: number;
  chargeable_km?: number;
  delivery_fee_cents?: number;
  basket_total_cents?: number;
  total_cents?: number;
};

/**
 * رقمين، وصاحبين، ومجموعهم ما يتكتبش: وقت تحضيرها هو الوعد، والطريق تقدير
 * بيتكتب لوحده. الطريق مش بتاعنا نعد بيه — الزحمة مش في إيدينا، فأي رقم
 * واحد فيه الاتنين بيبقى وعد مش تقدير.
 */

/** أبطأ مطبخ في السلة: الرقم اللي الأوردر بيتوقف عليه، ومعاه اسم صاحبه. */
export function prepCommitment(quote: {
  shops?: { name?: string | null; prep_minutes?: number | null }[];
}): { minutes: number; shopName: string | null } | null {
  const shops = quote.shops ?? [];
  if (shops.length === 0) return null;
  let slowest = shops[0];
  for (const shop of shops) {
    if (Number(shop.prep_minutes ?? 0) > Number(slowest.prep_minutes ?? 0)) slowest = shop;
  }
  return {
    minutes: Number(slowest.prep_minutes ?? 0),
    shopName: shops.length > 1 ? (slowest.name ?? null) : null,
  };
}

/**
 * الوعد من سطور السلة نفسها: أبطأ أكلة في السلة. المطعم بيحط وقت واحد
 * للمحل كله، ومطبخ بيتي كل أكلة ليها وقتها، فالسطر هو اللي شايل الرقم في
 * الحالتين. رقم واحد من قايمة واحدة، ومجموع ما بيتكتبش.
 */
export function prepFromLines(
  lines: { shop_id: string; shop_name: string; prep_minutes?: number | null }[],
): { minutes: number; shopName: string | null } | null {
  let slowest: { minutes: number; shopName: string | null } | null = null;
  for (const line of lines) {
    const minutes = Number(line.prep_minutes ?? 0);
    if (minutes <= 0) continue;
    if (!slowest || minutes > slowest.minutes) slowest = { minutes, shopName: line.shop_name };
  }
  if (!slowest) return null;
  const shops = new Set(lines.map((line) => line.shop_id));
  return { minutes: slowest.minutes, shopName: shops.size > 1 ? slowest.shopName : null };
}

/**
 * تقدير الطريق، لوحده ومن غير ما يتجمع على التحضير. بيظهر لما يبقى في مندوب
 * ماسك الأوردر؛ قبل كده مفيش طريق يتقدّر.
 */
export function travelEstimate(chargeableKm: number | undefined): number {
  const km = Number(chargeableKm ?? 0);
  return Math.max(8, Math.round((km / 20) * 60));
}

export type OrderItem = {
  id: string;
  name: string;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
  note: string | null;
};

export type OrderShop = {
  id: string;
  order_id: string;
  shop_id: string;
  position: number;
  subtotal_cents: number;
  status: 'pending' | 'accepted' | 'preparing' | 'ready' | 'rejected' | 'dropped';
  payment_method: 'cash' | 'wallet';
  payment_status: string;
  reject_reason: string | null;
  wallet_number_snapshot: string | null;
  accepted_at: string | null;
  ready_at: string | null;
  picked_up_at: string | null;
  refund_returned_at?: string | null;
  order_items?: OrderItem[];
  orders?: Order | null;
  shops?: { id: string; name: string; logo_url: string | null; phone: string | null } | null;
};

export type Order = {
  id: string;
  code: string;
  customer_id: string;
  courier_id: string | null;
  zone_id: string;
  status:
    | 'placed'
    | 'confirmed'
    | 'ready'
    | 'assigned'
    | 'picking_up'
    | 'delivering'
    | 'delivered'
    | 'failed'
    | 'cancelled';
  delivery_address_text: string;
  delivery_lat: number;
  delivery_lng: number;
  delivery_notes: string | null;
  shops_count: number;
  straight_km: string | number;
  /** بُعد المندوب عن نقطة الاستلام — null يعني مش معروف (مش صفر). */
  km_from_courier?: number | string | null;
  chargeable_km: number;
  delivery_fee_cents: number;
  basket_total_cents: number;
  total_cents: number;
  payment_mode: 'cash' | 'wallet';
  /** ليه الأوردر اتلغى — الشاشات بتقراه لعرض السبب، والعمود موجود في الجدول. */
  cancel_reason?: string | null;
  /** الأوردر محتاج تدخّل أوبس (المندوب مش قادر يوصّل مثلًا) — ده مش إلغاء. */
  needs_help?: boolean | null;
  /** لحظة دخول الأوردر «في الطريق» — ثابتة، بتتكتب مرة واحدة. */
  delivering_since?: string | null;
  needs_help_reason?: string | null;
  /** المحل قال إنه رفض يستلم الأكل راجع — شرط لقرار «دين على العميل». */
  return_refused_at?: string | null;
  placed_at: string;
  /** حالة تحويل الحجز المسبق: none / claimed / confirmed / expired. */
  transfer_state?: 'none' | 'claimed' | 'confirmed' | 'expired' | null;
  kind?: 'shop' | 'parcel' | 'buy_for_me';
  parcel_description?: string | null;
  order_shops?: OrderShop[];
};

/**
 * المحل بيقرر: الأكل رجعله ولا رفض يستلمه؟ ده إقرار مش دوسة عابرة،
 * والأوبس مش بتقدر تسجل دين على العميل من غيره (0354).
 */
export async function shopRefuseReturn(orderId: string, note?: string | null): Promise<void> {
  const { error } = await supabase.rpc('shop_confirm_refused_return', {
    p_order_id: orderId,
    p_note: note ?? null,
  });
  if (error) throw new Error(error.message);
}

export type BasketLineInput = { product_id: string; quantity: number; note?: string | null };

/**
 * Asks the server what this basket costs: the delivery fee comes from the
 * zone row and the route, never from the phone. Used while the basket is
 * being built, and place_order recomputes the same thing when it is placed.
 */
export async function quoteOrder(
  shopIds: string[],
  lat: number | null,
  lng: number | null,
  lines: BasketLineInput[],
): Promise<Quote> {
  if (shopIds.length === 0) return { ok: false, error: 'NO_SHOPS' };
  if (lat == null || lng == null) return { ok: false, error: 'ADDRESS_REQUIRED' };
  const { data, error } = await supabase.rpc('quote_order', {
    p_shop_ids: shopIds,
    p_lat: lat,
    p_lng: lng,
    p_items: lines.map((line) => ({
      product_id: line.product_id,
      quantity: line.quantity,
      note: line.note ?? null,
    })),
  });
  if (error) return { ok: false, error: error.message };
  return (data ?? { ok: false, error: 'NO_QUOTE' }) as Quote;
}

export type PlaceOrderInput = {
  shopIds: string[];
  lines: BasketLineInput[];
  addressText: string;
  lat: number;
  lng: number;
  notes?: string | null;
  paymentMode: 'cash' | 'wallet';
  /**
   * One token per tap, kept across retries of that same tap. Two taps on the
   * same basket are two orders; a retry after a dropped response is one.
   */
  clientToken: string;
};

/** A fresh token for one order attempt. Not per session, not per basket. */
export function newAttemptToken(): string {
  return `a${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
}

/** The only way an order is created. The server sets every number on it. */
export async function placeOrder(input: PlaceOrderInput): Promise<Order> {
  const { data, error } = await supabase.rpc('place_order', {
    p_shop_ids: input.shopIds,
    p_items: input.lines.map((line) => ({
      product_id: line.product_id,
      // الكمية عدد صحيح دايمًا: عمود quantity في السيرفر integer، وأي كسر
      // (من سلة قديمة محفوظة) بيرجع خطأ قاعدة بيانات بدل أوردر.
      quantity: Math.max(1, Math.min(99, Math.round(Number(line.quantity) || 1))),
      note: line.note ?? null,
    })),
    p_address_text: input.addressText,
    p_lat: input.lat,
    p_lng: input.lng,
    p_notes: input.notes ?? null,
    p_payment_mode: input.paymentMode,
    p_client_token: input.clientToken,
  });
  if (error) throw new Error(error.message);
  return data as Order;
}

// رقم المحفظة اتشال من الـselect المتداخل: 0187 سحبت قراءته من authenticated،
// فأي استعلام بيطلبه بيرجع 42501 ويسقط معاه الأوردر كله. العميل بياخده من
// snapshot الفاتورة (order_bill)، والمندوب من نفس المكان.
const ORDER_SELECT = '*, order_shops(*, order_items(*), shops(id, name, logo_url, phone))';

/** كود الأوردر (#PJSF) -> الـuuid. اللينك المباشر /order/PJSF كان بيرجع
 *  «الطلب ده مش متاح» لأن الشاشة بتقرا بالـuuid بس، والقراءة نفسها مسموحة
 *  لصاحب الأوردر (متأكدين: نفس الحساب بيقرا أوردره بـ200 بالكود وبالـuuid).
 *  فبنحوّل الكود لـuuid قبل القراءة بدل ما نرجّع صفحة فاضية. */
export async function orderIdByCode(code: string): Promise<string | null> {
  const clean = code.trim().replace(/^#/, '').toUpperCase();
  if (!clean) return null;
  const { data, error } = await supabase.from('orders').select('id').eq('code', clean).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { id: string } | null)?.id ?? null;
}

export async function getOrder(orderId: string): Promise<Order | null> {
  const { data, error } = await supabase.from('orders').select(ORDER_SELECT).eq('id', orderId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Order | null) ?? null;
}

/** What the expiry job writes as the cancel note when no courier took the order. */
export const AUTO_CANCEL_NO_COURIER = 'auto_cancelled_no_courier';

/**
 * سبب الإلغاء بيتكتب من السيرفر بأكواد إنجليزي (no shops left in the basket…)،
 * وكان بيطلع للعميل زي ما هو في نص الشاشة العربي. كل سبب نظامي له جملة عربي،
 * وأي كود مش معروف بيبقى جملة عربي عامة بدل ما يتسرّب إنجليزي.
 */
/**
 * الأسباب اللي مسموح توصلك للعميل. الإدارة بتختار من القايمة دي، ومش بتكتب
 * كلام حر: اللي بيتكتب في خانة السبب بيتطبع على شاشة العميل حرف بحرف.
 */
export const CUSTOMER_CANCEL_REASONS = [
  'مفيش مندوب متاح في المنطقة دلوقتي.',
  'المحل مش قادر يجهّز الأوردر.',
  'العميل طلب إلغاء الأوردر.',
  'مشكلة في العنوان، ومقدرناش نوصل.',
  'مشكلة في الدفع.',
  'الأوردر اتلغى من الإدارة.',
  // محل ساب التابلت ومحدش رد: ده اللي بيحصل فعلاً في أول يوم، وله جملة واضحة.
  'المحل ما ردّش على الأوردر.',
  // أوردر المندوب ماسكه: الأسباب اللي فوق كلها غلط في الحالة دي.
  'المندوب مقدرش يوصّل الأوردر.',
  'المندوب مش لاقي العنوان.',
  'محدش رد على المندوب.',
] as const;

/** الكلام الحر ما بيوصلش للعميل: لو مش من القايمة، بنقول جملة عامة. */
export function customerSafeCancelReason(reason: string | null | undefined): string | null {
  const value = (reason ?? '').trim();
  if (!value) return null;
  const match = (CUSTOMER_CANCEL_REASONS as readonly string[]).find((line) => line === value);
  return match ?? null;
}

/**
 * أسباب رفض المحل اللي بتوصل للعميل. المحل بيختار من القايمة، وأي كلام حر بيفضل
 * داخلي: عميل مش المفروض يقرا رقم موبايل أو لينك أو كلام مكتوب في لحظة غضب.
 */
export const SHOP_REJECT_REASONS = [
  'الصنف مش موجود.',
  'المحل مقفول دلوقتي.',
  'مش قادرين نجهّز الأوردر.',
  'الأوردر أكبر من طاقة المحل دلوقتي.',
  'حاجة تانية',
] as const;

export function customerSafeShopReason(raw: string | null | undefined): string {
  const value = (raw ?? '').trim();
  const match = (SHOP_REJECT_REASONS as readonly string[]).find((line) => line === value);
  if (!match || match === 'حاجة تانية') return 'المحل مش قادر يجهّز الأوردر.';
  return match;
}

/**
 * أسباب رفض الطرد من المندوب. القايمة دي هي اللي العميل بيقراها، والكلام الحر
 * بيفضل في السجل للادارة.
 */
export const PARCEL_REFUSE_REASONS = [
  'الطرد مش مطابق للوصف.',
  'الطرد مفتوح أو تالف.',
  'الطرد فيه حاجة ممنوعة.',
  'الطرد أكبر من المسموح.',
] as const;

export function customerSafeParcelReason(raw: string | null | undefined): string {
  const value = (raw ?? '').trim();
  const match = (PARCEL_REFUSE_REASONS as readonly string[]).find((line) => line === value);
  return match ?? 'الطرد مش مطابق للوصف.';
}

/** أسباب رفض المحل وقت المراجعة، ودي اللي صاحب المحل بيقراها لوحده. */
export const SHOP_REVIEW_REJECT_REASONS = [
  'الأوراق ناقصة أو مش واضحة.',
  'اسم المحل أو العنوان مش مطابق للأوراق.',
  'المحل برّه نطاق التوصيل.',
  'محتاجين صورة أوضح للمنيو.',
] as const;

/** أسباب رفض المندوب وقت المراجعة، وهي اللي المندوب بيقراها لوحده. */
export const COURIER_REVIEW_REJECT_REASONS = [
  'الأوراق ناقصة أو مش واضحة.',
  'صور الموتوسيكل أو اللوحة مش واضحة.',
  'الاسم أو رقم التليفون مش مطابق للأوراق.',
  'محتاجين صورة شخصية أوضح.',
] as const;

/** السبب اللي التطبيق بيكتبه لما العميل نفسه يلغي: من القايمة المسموح بيها،
 * فبيوصل للمحل والإدارة زي ما هو، وبيرجع للعميل بصيغة المخاطب. */
export const CUSTOMER_SELF_CANCEL = 'العميل طلب إلغاء الأوردر.';

/**
 * كلمة الحالة اللي العميل بيقراها. مش اسم الحالة الداخلي: العميل مش عايز يعرف
 * إن الأوردر «confirmed»، عايز يعرف الأكل فين.
 */
export function customerOrderWord(status: string): string {
  switch (status) {
    case 'placed':
      return 'مستني المحل يقبل';
    case 'confirmed':
      return 'المحل بيجهّز';
    case 'ready':
      return 'جاهز ومستني مندوب';
    case 'assigned':
      return 'المندوب في السكة للمحل';
    case 'picking_up':
      return 'المندوب بيستلم';
    case 'delivering':
      return 'في الطريق ليك';
    case 'delivered':
      return 'وصل';
    case 'cancelled':
    case 'failed':
      return 'اتلغى';
    default:
      return status;
  }
}

/**
 * نفس الجملة اللي شاشة العميل بتعرضها، متجممّعة من حالة الأوردر وحالة محطاته.
 * الأوبس بيشوفها جنب اسم الحالة الداخلي، عشان لما عميل يتصل ويقول «التطبيق
 * قالي كذا» يكون في إيد اللي بيرد نفس الكلام اللي العميل شافه.
 */
export function customerHeadline(input: {
  status: string;
  hasCourier: boolean;
  pickedUp: boolean;
  stops: { status: string }[];
}): string {
  const live = input.stops.filter((row) => row.status !== 'rejected' && row.status !== 'dropped');
  const pending = live.filter((row) => row.status === 'pending').length;
  const accepted = live.filter((row) => ['accepted', 'preparing', 'ready'].includes(row.status)).length;
  switch (input.status) {
    case 'placed':
      // «بيجهّز» بتاعة الحالة اللي بعد القبول، مش قبلها: الأوردر لسه `placed`
      // حتى لو المحلات قبلت، فالجملة كانت بتقول للعميل إن الطبخ بدأ وهو لسه
      // ما بدأش، وده اللي خلّى واحد قارئ كويس يستنتج إن زرار الإلغاء مكسور.
      return pending > 0 ? 'مستني المحل يقبل الأوردر' : 'المحل قبل الأوردر، ومستنيين التأكيد';
    case 'confirmed':
      if (input.hasCourier && !input.pickedUp) return 'المحل بيجهّز، والمندوب في السكة للمحل';
      return accepted > 0 ? 'المحل بيجهّز الأوردر' : 'اتأكد من المحلات';
    case 'ready':
      return input.hasCourier ? 'المندوب في السكة للمحل' : 'جاهز ومستني مندوب';
    case 'assigned':
      return 'المندوب في السكة للمحل';
    case 'picking_up':
      return 'المندوب بيستلم من المحل';
    case 'delivering':
      return 'المندوب في السكة ليك';
    case 'delivered':
      return 'وصل';
    case 'cancelled':
    case 'failed':
      return 'اتلغى';
    default:
      return input.status;
  }
}

/** كلمة الحالة من ناحية المندوب: هو مش محتاج يعرف إنه «اتسند»، هو ماسكه. */
export function courierOrderWord(status: string): string {
  switch (status) {
    case 'confirmed':
    case 'ready':
    case 'assigned':
      return 'معاك، لسه ما استلمتش';
    case 'picking_up':
      return 'استلمت';
    case 'delivering':
      return 'في السكة للعميل';
    case 'delivered':
      return 'اتسلّم';
    case 'cancelled':
    case 'failed':
      return 'اتلغى';
    default:
      return status;
  }
}

export function cancelReasonArabic(
  reason: string | null | undefined,
  noCourierText: string,
  who: 'customer' | 'other' = 'other',
): string | null {
  if (!reason) return null;
  const value = reason.trim();
  // العميل اللي لغى بنفسه مايتقالهوش «اتلغى من الإدارة»: ده بيقرا كإن حد تاني
  // خد القرار، وهو اللي خده.
  if (value === CUSTOMER_SELF_CANCEL) {
    // نفس النص بيستخدمه العميل لما يلغي بنفسه والإدارة لما تسجّل إنه طلب
    // الإلغاء. الجملة لازم تتبع اللي داس فعلاً، مش الكلمة اللي اتختارت.
    return who === 'customer'
      ? 'إنت اللي لغيت الأوردر، فمفيش حاجة هتتبعت.'
      : 'إنت طلبت إلغاء الأوردر، فاتلغى.';
  }
  if (value === AUTO_CANCEL_NO_COURIER) return noCourierText;
  if (value === 'no shops left in the basket') return 'كل المحلات رفضت الأوردر، فاتلغى.';
  if (value === 'every shop dropped out after a courier took it') {
    return 'كل المحلات شالت نفسها من الأوردر بعد ما المندوب خده.';
  }
  const noCourier = /^no courier took it in (\d+) minutes/i.exec(value);
  if (noCourier) return `محدش من المندوبين خد الأوردر في ${noCourier[1]} دقيقة.`;
  // ملاحظات الساعة اللي بتقفل الأوردر لوحده: فيها رقم الدقايق، فمش بتتطابق مع
  // القايمة الحرفية، والعميل كان بياخد «الأوردر اتلغى من الإدارة» بدلها. الرقم
  // بيتغيّر (15 و30 و120)، فالمطابقة بالنص الثابت.
  if (/^المحل مردش على الأوردر خلال \d+ دقيقة/.test(value)) {
    return 'المحل ما ردّش على الأوردر في الوقت، فالأوردر اتقفل لوحده.';
  }
  if (/^محدش خد الأوردر خلال \d+ دقيقة/.test(value)) {
    return 'محدش من المندوبين خد الأوردر في الوقت، فالأوردر اتقفل لوحده.';
  }
  // كلام الإدارة ما بيعديش غير لو من القايمة المسموح بيها. أي كلام حر تاني
  // بيتشال، لأن اللي بيتكتب هناك بيتطبع على شاشة العميل زي ما هو.
  const safe = customerSafeCancelReason(value);
  if (safe) return safe;
  if (/[\u0600-\u06FF]/.test(value)) return 'الأوردر اتلغى من الإدارة.';
  return 'الأوردر اتلغى. لو محتاج تعرف السبب بالظبط، كلّمنا.';
}

/**
 * The 4-digit code the customer reads to the courier at the door. It lives in
 * its own table so a courier never receives it with the order row.
 */
export async function getOrderCode(orderId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('order_codes')
    .select('code')
    .eq('order_id', orderId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { code: string } | null)?.code ?? null;
}

/** Why the order was cancelled, in the words the person will read. */
/** مين لغى فعلاً: العميل ولا الإدارة ولا النظام. بيقرا الحدث نفسه. */
export async function orderCancelWho(orderId: string): Promise<'customer' | 'ops' | 'courier' | 'system' | null> {
  const { data, error } = await supabase
    .from('order_events')
    .select('actor_role, created_at')
    .eq('order_id', orderId)
    .eq('to_state', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) return null;
  const role = (data ?? [])[0]?.actor_role ?? null;
  return role === 'customer' || role === 'ops' || role === 'courier' || role === 'system' ? role : null;
}

export async function orderCancelReason(orderId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('order_cancel_reason', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

/** Whether the courier has taken the delivery fee in cash yet. */
export async function orderDeliveryFeeState(
  orderId: string,
): Promise<{ delivery_fee_cents: number; collected_at: string | null } | null> {
  const { data, error } = await supabase.rpc('order_delivery_fee_state', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return (data as { delivery_fee_cents: number; collected_at: string | null } | null) ?? null;
}

/** The fee that would apply on a new drop-off point, before anything is saved. */
export async function quoteOrderAddressChange(
  orderId: string,
  lat: number,
  lng: number,
): Promise<{
  delivery_fee_cents: number;
  current_fee_cents: number;
  chargeable_km: number;
  straight_km: number;
  capped: boolean;
}> {
  const { data, error } = await supabase.rpc('quote_order_address_change', {
    p_order_id: orderId,
    p_lat: lat,
    p_lng: lng,
  });
  if (error) throw new Error(error.message);
  return data as {
    delivery_fee_cents: number;
    current_fee_cents: number;
    chargeable_km: number;
    straight_km: number;
    capped: boolean;
  };
}

/** Move the drop-off point before pickup. The delivery fee follows the address. */
export async function changeOrderAddress(
  orderId: string,
  addressText: string,
  lat: number,
  lng: number,
): Promise<{ delivery_fee_cents: number; previous_fee_cents: number; changed: boolean }> {
  const { data, error } = await supabase.rpc('customer_set_order_address', {
    p_order_id: orderId,
    p_address_text: addressText,
    p_lat: lat,
    p_lng: lng,
  });
  if (error) throw new Error(error.message);
  return data as { delivery_fee_cents: number; previous_fee_cents: number; changed: boolean };
}

export const MY_ORDERS_PAGE = 30;

export async function myOrders(offset = 0): Promise<Order[]> {
  // فلتر العميل بالـid الحقيقي، مش بالـRLS وبس. من غير الفلتر، الاستعلام
  // بيقرا `orders` بترتيب `placed_at` لحد ما يلاقي ٣٠ صف مسموح — يعني عميل
  // عنده أوردرين بيتقري له الجدول كله، وده اللي طلّع `57014 statement timeout`.
  // القياس (عميل عنده أوردرين): بدون فلتر ٤٦٣ms · بـauth.uid() ٢٠٧٩ms ·
  // بالـid الحقيقي ١٤٨ms. الفرق كله في إن الباني بياخد العمود المفهرس.
  const userId = await currentUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_SELECT)
    .eq('customer_id', userId)
    .order('placed_at', { ascending: false })
    // صفحة صفحة: السقف كان ٣٠ من غير «حمّل أكتر»، وعميل عنده ٥٤ أوردر
    // كان ٢٤ منهم مش بيوصلوا خالص. الصفحة ٣٠ والمزيد بزرار.
    .range(offset, offset + MY_ORDERS_PAGE - 1);
  if (error) throw new Error(error.message);
  return (data ?? []) as Order[];
}


/** Everything the shop's own order board shows: its part of each basket. */
export type OrderShopPayment = {
  payment_method: 'cash' | 'wallet';
  payment_status: string;
  transfer_reference: string | null;
  transfer_note: string | null;
  claimed_at: string | null;
  confirmed_at: string | null;
  amount_cents: number;
};

/**
 * The transfer evidence on one shop line. The reference is what the customer
 * typed from their own wallet message, so the shop is confirming a number it
 * can check, not just a button someone pressed.
 */
export async function orderShopPayment(orderShopId: string): Promise<OrderShopPayment | null> {
  const { data, error } = await supabase.rpc('order_shop_payment', { p_order_shop_id: orderShopId });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return (row as OrderShopPayment | null) ?? null;
}

/** The customer says the transfer is done and gives the reference number. */
export async function claimTransfer(
  orderShopId: string,
  reference: string,
  note?: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('payment_claim_transfer', {
    p_order_shop_id: orderShopId,
    p_reference: reference,
    p_note: note ?? null,
  });
  if (error) throw new Error(error.message);
}

/** The shop confirms the money arrived, or ops does it for them. */
export async function confirmTransfer(orderShopId: string): Promise<void> {
  const { error } = await supabase.rpc('payment_confirm_transfer', { p_order_shop_id: orderShopId });
  if (error) throw new Error(error.message);
}

export async function shopOrderShops(shopIds: string[]): Promise<OrderShop[]> {
  if (shopIds.length === 0) return [];
  const { data, error } = await supabase
    .from('order_shops')
    .select('*, order_items(*), orders(*), shops(id, name, logo_url, phone)')
    .in('shop_id', shopIds)
    .order('created_at', { ascending: false })
    .limit(40);
  if (error) throw new Error(error.message);
  return (data ?? []) as OrderShop[];
}

export async function shopTransition(orderShopId: string, target: string, note?: string | null): Promise<void> {
  const { error } = await supabase.rpc('order_shop_transition', {
    p_order_shop_id: orderShopId,
    p_target: target,
    p_note: note ?? null,
  });
  if (error) throw new Error(error.message);
}

/** العميل اختار يستنى: بيتسجل الاختيار والسؤال بيقف، ومفيش أي حاجة تانية بتتغير. */
export async function keepWaiting(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('order_keep_waiting', { p_order_id: orderId });
  if (error) throw new Error(error.message);
}

export async function orderTransition(orderId: string, target: string, note?: string | null): Promise<void> {
  const { error } = await supabase.rpc('order_transition', {
    p_order_id: orderId,
    p_target: target,
    p_note: note ?? null,
  });
  if (error) throw new Error(error.message);
}

/** The courier's name and number, for the customer whose order he is carrying. */
/** How the customer says they will pay the shop: wallet or card. Display only. */
export async function orderPaymentChoice(orderId: string): Promise<'wallet' | 'card' | null> {
  const { data, error } = await supabase.rpc('order_payment_choice', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return (data as 'wallet' | 'card' | null) ?? null;
}

export async function setOrderPaymentChoice(
  orderId: string,
  choice: 'wallet' | 'card' | null,
): Promise<void> {
  const { error } = await supabase.rpc('set_customer_payment_choice', {
    p_order_id: orderId,
    p_choice: choice,
  });
  if (error) throw new Error(error.message);
}

export async function orderCourierContact(
  orderId: string,
): Promise<{ name: string | null; phone: string | null } | null> {
  const { data, error } = await supabase.rpc('order_courier_contact', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return (data as { name: string | null; phone: string | null } | null) ?? null;
}

/** نفس رقم العميل، لكن لكل الأوردرات الظاهرة في نداء واحد. */
export async function shopCustomerContacts(
  orderIds: string[],
): Promise<Record<string, { name: string | null; phone: string | null } | { error: string }>> {
  if (orderIds.length === 0) return {};
  const { data, error } = await supabase.rpc('shop_customer_contacts', { p_order_ids: orderIds });
  if (error) throw new Error(error.message);
  return (data ?? {}) as Record<string, { name: string | null; phone: string | null } | { error: string }>;
}

/** The customer's name and number, for the shop that has a line in this order. */
export async function shopCustomerContact(
  orderId: string,
): Promise<{ name: string | null; phone: string | null } | null> {
  const { data, error } = await supabase.rpc('shop_customer_contact', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return (data as { name: string | null; phone: string | null } | null) ?? null;
}

/**
 * عدد أوردرات العميل — القرار بيتاخد من السيرفر مش من حالة محلية.
 * لو القراءة نفسها فشلت بترجع صفر: السيرفر مش بيمنع أول أوردر أصلًا.
 */
export async function myOrderCount(profileId: string): Promise<number> {
  const { count, error } = await supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('customer_id', profileId);
  return error ? 0 : count ?? 0;
}
