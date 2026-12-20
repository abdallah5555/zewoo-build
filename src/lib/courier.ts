import { supabase } from './supabase';
import { noteAction, reportError } from './errorReport';
import type { Order } from './orders';

export type CourierItem = {
  name: string;
  quantity: number;
  line_total_cents: number;
  note: string | null;
};

export type CourierStop = {
  order_shop_id: string;
  shop_id: string;
  position: number;
  name: string;
  address: string;
  phone: string | null;
  lat: number;
  lng: number;
  status: 'pending' | 'accepted' | 'preparing' | 'ready' | 'rejected' | 'dropped';
  subtotal_cents: number;
  payment_method: 'cash' | 'wallet';
  payment_status: string;
  wallet_number: string | null;
  picked_up_at: string | null;
  items: CourierItem[];
};

export type CourierBasket = {
  order_id: string;
  code: string;
  status: string;
  mine: boolean;
  shops_count: number;
  straight_km: number | string;
  /** بُعد المندوب عن نقطة الاستلام — null يعني مش معروف. */
  km_from_courier?: number | string | null;
  /** دقايق من لحظة ما الأوردر دخل «في الطريق» — null لو مش في الطريق. */
  delay_minutes?: number | string | null;
  chargeable_km: number;
  delivery_fee_cents: number;
  delivery_fee_collected: boolean;
  basket_total_cents: number;
  total_cents: number;
  payment_mode: 'cash' | 'wallet';
  kind?: 'shop' | 'parcel' | 'buy_for_me';
  parcel_description?: string | null;
  parcel_photo_path?: string | null;
  parcel_confirmed_at?: string | null;
  cash_basket_cents: number;
  ready_at: string | null;
  placed_at: string | null;
  assigned_at: string | null;
  dropoff: { address: string; lat: number; lng: number; notes: string | null };
  shops: CourierStop[];
  /**
   * المحلات اللي شالت نفسها من السلة وهو ماسكها (0147). السبب كلام محل حر،
   * فبيمر على القايمة المقفولة قبل ما يوصل للمندوب.
   */
  dropped_stops?: {
    order_shop_id: string;
    shop_id: string | null;
    name: string;
    status: string;
    reason: string | null;
    at: string;
  }[];
};

export type CourierWallet = {
  is_available: boolean;
  is_suspended: boolean;
  suspended_reason: string | null;
  deliveries_total: number;
  deliveries_today: number;
  earning_open_cents: number;
  earning_settled_cents: number;
  cash_in_hand_cents: number;
  cash_limit_cents: number;
  capacity_stops: number;
  active_stops: number;
};

/**
 * Every courier account gets its own couriers row from here. The table itself
 * stays ops-only; the function only ever writes the caller's own row.
 */
export async function registerCourier(): Promise<void> {
  const { error } = await supabase.rpc('courier_register');
  if (error) throw new Error(error.message);
}

export async function courierWallet(): Promise<CourierWallet> {
  const { data, error } = await supabase.rpc('courier_wallet');
  if (error) throw new Error(error.message);
  return data as CourierWallet;
}

/** Ready baskets in the zone, each with every pickup and the drop-off. */
export async function basketFeed(): Promise<CourierBasket[]> {
  const { data, error } = await supabase.rpc('courier_basket_feed');
  if (error) throw new Error(error.message);
  return (data ?? []) as CourierBasket[];
}

export async function getBasket(orderId: string): Promise<CourierBasket> {
  const { data, error } = await supabase.rpc('courier_basket', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  // A basket id that no longer exists comes back as null instead of an error, so
  // the dead-link screen stays the same without a failed request behind it.
  if (!data) throw new Error('ORDER_NOT_FOUND');
  return data as CourierBasket;
}

/**
 * When the courier took the delivery fee in cash. `courier_basket` stopped
 * returning `delivery_fee_collected`, so the screen asked a field that no
 * longer exists and the fee button showed even after the fee was taken. This
 * reads the ledger row itself, so the button and the deliver gate agree with
 * the server's own guard.
 */
/**
 * عميل الأوردر — الـid بيتقرا من الأوردر نفسه.
 *
 * ليه هنا مش في الشاشة: الشاشة كانت بتضرب `orders` مباشرة عشان تجيب
 * `customer_id`، ومن نفس المكان بيتحدد مين بيتقيّم. أي قراءة بيانات جوه
 * الواجهة بتخلي تغيير الشكل أو الصلاحيات محتاج لمس الشاشة.
 */
export async function orderCustomerId(orderId: string): Promise<string | null> {
  const { data } = await supabase.from('orders').select('customer_id').eq('id', orderId).maybeSingle();
  return (data as { customer_id: string } | null)?.customer_id ?? null;
}

/** الرقم متأكد من الويب هوك، فالشاشة بتقراه من البروفايل بدل ما تثق بعلم محلي. */
export async function numberConfirmed(): Promise<boolean> {
  const { data } = await supabase.from('profiles').select('number_confirmed').single();
  return Boolean((data as { number_confirmed: boolean } | null)?.number_confirmed);
}

export async function deliveryFeeState(orderId: string): Promise<{ collected_at: string | null; delivery_fee_cents: number }> {
  const { data, error } = await supabase.rpc('order_delivery_fee_state', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  const row = (data ?? {}) as { collected_at?: string | null; delivery_fee_cents?: number };
  return { collected_at: row.collected_at ?? null, delivery_fee_cents: row.delivery_fee_cents ?? 0 };
}

/** Takes the whole basket. The server checks capacity, basket count and cash. */
/** The delivery fee is cash from the customer at handover; taking it settles his earning. */
export async function collectDeliveryFee(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('courier_collect_delivery_fee', { p_order_id: orderId });
  if (error) throw new Error(error.message);
}

/**
 * «العميل مش راضي يدفع» و«مش راضي يدّي الكود»: المندوب واقف على الباب ومحتاج
 * حركة. الأولوية للعلم على الأوردر نفسه (courier_flag_delivery_problem)، وده
 * اللي الأوبس بيشوفه على اللوحة. لو الدالة لسه ما نزلتش، بنبلّغ على قناة
 * التقارير عشان الدوسة ما تبقاش ميتة، والجملة اللي المندوب بيقراها بتتقال
 * بعد ما الاتنين يردّوا.
 */
export async function flagDeliveryProblem(
  orderId: string,
  reason: 'customer_wont_pay' | 'customer_wont_give_code',
): Promise<void> {
  noteAction(`delivery problem: ${reason}`);
  const { error } = await supabase.rpc('courier_flag_delivery_problem', {
    p_order_id: orderId,
    p_reason: reason,
  });
  if (!error) return;
  // الفشل ما يبقاش نجاح: قبل كده كنا بنسجّل الخطأ ونكمّل، فالشاشة كانت بتقول
  // «بلغنا الإدارة» والبلاغ ما وصلش. دلوقتي بنسجّله ونرمي، فالشاشة بتوقف
  // والزرارين بيفضلوا مكانهم والمندوب يشوف إن البلاغ ما اتسجلش.
  await reportError({
    message: 'courier delivery problem',
    screen: `basket/${orderId}`,
    note: `${reason} (order flag failed: ${error.message.slice(0, 80)})`,
    source: 'auto',
  });
  throw new Error(error.message);
}

/**
 * خد السلة. السيرفر بيرجّع صف فاضي (null) لما تكون مش الأقرب للأوردر في أول
 * ٤٥ ثانية (هجرة 0291) — مش خطأ، مجرد «مش دورك دلوقتي». بنرمي رسالة عربية
 * مفهومة بدل ما الشاشة تقول «مفيش بيانات»، والأوردر بيفضل ظاهر له عشان
 * يجرّب تاني.
 */
/**
 * الرفض بيرمي من السيرفر في حالة الاتجاه العكسي (OPPOSITE_DIRECTION diff=... active=...)،
 * والرمية لازم تفضل عشان أي نسخة قديمة على أي تليفون تتصرف صح. فالصف بيتكتب من
 * هنا بالأرقام اللي في الرسالة، ولو الرسالة مش مفهومة بيتكتب الكود بس.
 * الفشل في التسجيل ما يوقفش المندوب: ده رقم للضبط، مش خطوة في الشغل.
 */
async function logClaimRefusal(orderId: string, message: string): Promise<void> {
  const code = (message.match(/^[A-Z_]+/)?.[0] ?? '').trim();
  // 0318: كل رفض بيتسجل، مش كودين بس. قبل كده رفض السقف ما كانش بيسيب صف،
  // فما كانش فيه طريقة نعرف بيها الرفض جه من السيرفر ولا من الشاشة.
  const REFUSALS = new Set([
    'OPPOSITE_DIRECTION', 'NEARER_COURIER_EXISTS', 'CAPACITY_EXCEEDED',
    'BASKET_LIMIT_REACHED', 'HOLDING_LIMIT_REACHED', 'CASH_LIMIT_REACHED',
    'ORDER_ALREADY_TAKEN', 'ORDER_NOT_READY_YET', 'ALREADY_REJECTED_BY_YOU',
    'COURIER_NOT_APPROVED', 'CANNOT_TAKE_YOUR_OWN_ORDER',
  ]);
  if (!REFUSALS.has(code) && !code.startsWith('ORDER_NOT_OPEN')) return;
  const nums = /OPPOSITE_DIRECTION\s+diff=(\d+(?:\.\d+)?)\s+active=(\d+)/.exec(message);
  const { data: who } = await supabase.auth.getUser();
  const courierId = who.user?.id;
  if (!courierId) return;
  await supabase.from('courier_claim_refusals').insert({
    order_id: orderId,
    courier_id: courierId,
    // صريح: الصف ده رفض. الجدول بيسجل كمان صفوف «عدّى» (زي NO_ELIGIBLE_NEARER)،
    // ولو مفيش عمود بيقول الفرق فالعدّ بيغلط.
    outcome: 'refused',
    ...(nums ? { diff_degrees: Number(nums[1]), active_orders: Number(nums[2]) } : {}),
    // الأرقام اللي السيرفر بيبعتها مع الكود (capacity=20 active=2، holding=2 …)
    // بتتخزن كاملة في reason عشان الصف يقول الحكاية كلها.
    reason: `${code}${message.slice(code.length).trim() ? ` ${message.slice(code.length).trim()}` : ''}`.slice(0, 200),
  });
}

export async function claimBasket(orderId: string): Promise<void> {
  const { data, error } = await supabase.rpc('courier_claim_basket', { p_order_id: orderId });
  if (error) {
    await logClaimRefusal(orderId, error.message).catch(() => undefined);
    throw new Error(error.message);
  }
  if (!data) throw new Error('NEARER_COURIER_EXISTS');
}

export async function rejectBasket(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('courier_reject_basket', { p_order_id: orderId });
  if (error) throw new Error(error.message);
}

export async function setAvailability(available: boolean): Promise<void> {
  const { error } = await supabase.rpc('courier_set_availability', { p_available: available });
  if (error) throw new Error(error.message);
}

export async function setCourierLocation(lat: number, lng: number): Promise<void> {
  const { error } = await supabase.rpc('courier_set_location', { p_lat: lat, p_lng: lng });
  if (error) throw new Error(error.message);
}

/** Picked up from one shop. For a cash shop this also records that he paid it. */
export async function pickupStop(orderShopId: string): Promise<void> {
  const { error } = await supabase.rpc('order_shop_pickup', { p_order_shop_id: orderShopId });
  if (error) throw new Error(error.message);
}

/** Today's net delivery earnings, and every trip behind the number. */
export type CourierDayTrip = {
  order_id: string;
  code: string;
  delivered_at: string;
  kind: string;
  fee_cents: number;
  fee_recorded: boolean;
  fee_collected: boolean;
  stops: number;
};
/** مشوار كان في إيده واتلغى: بيفضل في سجله، والأجرة باينة اتسجلت ولا لأ. */
export type CourierDayCancelled = {
  order_id: string;
  code: string;
  status: string;
  cancel_reason: string | null;
  closed_at: string;
  fee_cents: number;
  fee_recorded: boolean;
  picked_stops: number;
};

export type CourierDay = {
  day_start: string;
  trips: CourierDayTrip[];
  cancelled_trips?: CourierDayCancelled[];
  trips_count: number;
  earning_cents: number;
  unrecorded_count: number;
  unrecorded_cents: number;
  cash_in_hand_cents: number;
};

/** The counter resets at Cairo midnight. A trip with no recorded fee is counted
 *  out loud instead of quietly leaving the total short. */
export async function courierDay(): Promise<CourierDay> {
  const { data, error } = await supabase.rpc('courier_day');
  if (error) throw new Error(error.message);
  return data as CourierDay;
}

/** Cash taken from the customer at the door, plus the delivery earning. */
export async function collectCash(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('payment_collect_cash', { p_order_id: orderId });
  if (error) throw new Error(error.message);
}

/** One shop's cash, for the stop whose money he is holding right now. */
export async function collectCashStop(orderShopId: string): Promise<void> {
  const { error } = await supabase.rpc('payment_collect_cash_stop', { p_order_shop_id: orderShopId });
  if (error) throw new Error(error.message);
}

/** Closes the basket with the 4-digit code the customer reads at the door. */
export async function deliverBasket(orderId: string, code: string): Promise<void> {
  const { error } = await supabase.rpc('order_transition', {
    p_order_id: orderId,
    p_target: 'delivered',
    p_code: code,
  });
  if (error) throw new Error(error.message);
}

/**
 * كل أوردر في إيده: القاعدة في السيرفر (`courier_active_orders`, هجرة 0290) —
 * courier_id بتاعه وحالته مش مسلّمة ومش ملغية. مفيش شرط مكتوب هنا تاني،
 * عشان ما يحصلش إن أوردر يختفي من الشاشة وهو لسه شغال (حصل مع طرد TJP6).
 */
export async function myActiveBaskets(_courierId: string): Promise<Order[]> {
  const { data, error } = await supabase.rpc('courier_active_orders');
  if (error) throw new Error(error.message);
  return (data ?? []) as Order[];
}

/**
 * زرار «سيب الأوردر» مايظهرش قبل ما الدالة تبقى موجودة في الداتابيز (0140).
 * زرار بيرمي غلط أسوأ من زرار مش موجود: بنفتحه أول ما الهجرة تتنفذ.
 */
export const COURIER_RELEASE_ENABLED = true;

/**
 * أسباب إن المندوب يسيب أوردر. القايمة دي متطابقة مع اللي في الداتابيز
 * (courier_release_order بترفض أي سبب مش منها)، فما ينفعش يتفرقوا.
 */
export const COURIER_RELEASE_REASONS = [
  'العجلة باظت.',
  'مش قادر أوصل للمحل.',
  'المحل مقفول أو مش موجود.',
  'المنطقة مش آمنة دلوقتي.',
  'حاجة طارئة عندي.',
] as const;

/**
 * بيسيب الأوردر ويرجّعه يستنى مندوب تاني. الدالة في السيرفر بتاعتة: لو
 * الأوردر اتساب خلاص بترجع من غير غلط، فالدوسة التانية على نت وحش ما بتعملش
 * حاجة وما بتكسرش الشاشة.
 */
export async function releaseBasket(orderId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('courier_release_order', {
    p_order_id: orderId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
}

/**
 * آخر أوردر كان مع المندوب واتقفل. 0142 بتعتمد على last_courier_id اللي بيفضل
 * بعد الإلغاء، فبترجّع الأوردر حتى لو التليفون كان مقفول وقت الإلغاء.
 */
export type RecentClosedOrder = {
  id: string;
  code: string;
  status: string;
  cancel_reason: string | null;
  updated_at: string;
  /**
   * الأجرة اللي اتسجلت له على الأوردر ده، بالقروش. صفر معناها إنه ما استحقش
   * حاجة (اتلغى قبل الاستلام)، وأي رقم أكبر معناها إن المنصة دفعتهوله بعد
   * الاستلام. الكارت بيفرق بين الحالتين بالرقم ده، مش بالتخمين.
   */
  earning_cents: number;
};

export type CourierTrip = {
  id: string;
  code: string;
  status: string;
  cancel_reason: string | null;
  closed_at: string;
  total_cents: number;
  delivery_fee_cents: number;
  earning_cents: number;
  shops: string;
};

/**
 * تاريخ مشاوير المندوب — قراية بس. السقف ٥٠، و«حمّل أكتر» بند بعد الإطلاق.
 * الأجر بيتقرا من cash_ledger زي ما هو مكتوب، مش محسوب هنا.
 */
export async function myTrips(limit = 50): Promise<CourierTrip[]> {
  const { data, error } = await supabase.rpc('courier_my_trips', { p_limit: limit });
  if (error) throw new Error(error.message);
  return (data ?? []) as CourierTrip[];
}

/** نصيب الدين اللي بيتحصل مع الأوردر ده (صفر لو مفيش). */
export async function orderDebtShare(orderId: string): Promise<number> {
  const { data, error } = await supabase.rpc('order_debt_share', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/** المندوب بيقبض نصيب الدين مع الأوردر. السيرفر بيرفض لو مفيش دين أو اتقبض قبل كده. */
export async function collectDebt(orderId: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc('courier_collect_debt', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return (data ?? {}) as Record<string, unknown>;
}

/** نصيب الكابتن على مشاوير المندوب: سطر مستقل في كشفه، باسم الأسطول. */
export type CaptainCut = {
  id: string;
  code: string;
  at: string;
  amount_cents: number;
  note: string | null;
  fleet_name: string | null;
};

export async function myCaptainCuts(): Promise<CaptainCut[]> {
  const { data, error } = await supabase.rpc('courier_my_captain_cuts');
  if (error) throw new Error(error.message);
  return (data ?? []) as CaptainCut[];
}

export async function recentClosedOrder(): Promise<RecentClosedOrder | null> {
  const { data, error } = await supabase.rpc('courier_recent_closed');
  if (error) throw new Error(error.message);
  return (data as RecentClosedOrder | null) ?? null;
}

/** أوردر كان في إيد المندوب واتقفل: بنجيب حالته وسببه عشان نقوله إيه اللي حصل. */
export async function closedOrderBrief(
  orderId: string,
): Promise<{ id: string; code: string; status: string; cancel_reason: string | null; updated_at: string | null } | null> {
  const { data, error } = await supabase
    .from('orders')
    .select('id, code, status, cancel_reason, updated_at')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { id: string; code: string; status: string; cancel_reason: string | null; updated_at: string | null } | null) ?? null;
}

/** The customer's name and number, for the courier carrying this basket. */
export async function courierCustomerContact(
  orderId: string,
): Promise<{ name: string | null; phone: string | null } | null> {
  const { data, error } = await supabase.rpc('courier_customer_contact', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return (data as { name: string | null; phone: string | null } | null) ?? null;
}

/** The parcel photo the pickup step will not go through without. */
export async function parcelSetPhoto(orderShopId: string, imagePath: string): Promise<void> {
  const { error } = await supabase.rpc('parcel_set_photo', {
    p_order_shop_id: orderShopId,
    p_image_path: imagePath,
  });
  if (error) throw new Error(error.message);
}

/** The courier says the parcel in his hand is the one that was described. */
export async function parcelConfirmMatch(orderShopId: string): Promise<void> {
  const { error } = await supabase.rpc('parcel_confirm_match', { p_order_shop_id: orderShopId });
  if (error) throw new Error(error.message);
}

/** The parcel is not what was described: it is cancelled with the reason on it. */
export async function parcelRefuse(orderShopId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('parcel_refuse', {
    p_order_shop_id: orderShopId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
}

/** تنبيه «أوردر مستني في منطقتك»: بيخلي المندوب متاح ويرجّعله السلة. */
export async function acceptAvailabilityNudge(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('courier_accept_nudge', { p_order_id: orderId });
  if (error) throw new Error(error.message);
}

// ── ترتيب الأوردرات: التطبيق يقترح، والمندوب يوافق أو يرتّب بإيده ──────────
//
// القواعد (main، 15 ديسمبر): الأكل ما يبردش أهم من أقصر طريق — الأقدم الأول،
// والمسافة بتحسم التعادل بس. سبب واحد قصير لكل أوردر. لو المندوب رتّب بإيده
// ما نجادلوش وما نرجّعش ترتيب التطبيق. مفيش أي نداء زيادة وقت فتح الشاشة:
// كل اللي محتاجينه موجود في الأوردرات اللي محمّلة أصلًا.

export type PlanReason = 'أقدم أوردر' | 'قريب منك' | 'في نفس الاتجاه';

const km = (order: Order): number => {
  const value = Number(order.straight_km ?? NaN);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
};

/** المسافة بين نقطتين بالكيلومتر (خط مستقيم). */
function gapKm(a: Order, b: Order): number {
  const lat1 = Number(a.delivery_lat);
  const lng1 = Number(a.delivery_lng);
  const lat2 = Number(b.delivery_lat);
  const lng2 = Number(b.delivery_lng);
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return Number.POSITIVE_INFINITY;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * الترتيب المقترح: الأقدم الأول، والتعادل (فرق أقل من ٥ دقايق) بيتحسم بالأقرب.
 * لو المندوب عنده ترتيب محفوظ، ترتيبه هو اللي بيمشي وأي أوردر جديد بيتحط آخر.
 */
export function suggestOrder(orders: Order[], savedIds: string[] = []): Order[] {
  const suggested = [...orders].sort((a, b) => {
    const at = new Date(a.placed_at ?? 0).getTime();
    const bt = new Date(b.placed_at ?? 0).getTime();
    if (Math.abs(at - bt) > 5 * 60 * 1000) return at - bt;
    return km(a) - km(b) || at - bt;
  });
  if (savedIds.length === 0) return suggested;
  const byId = new Map(orders.map((order) => [order.id, order]));
  const saved = savedIds
    .map((id) => byId.get(id))
    .filter((order): order is Order => Boolean(order));
  const rest = suggested.filter((order) => !savedIds.includes(order.id));
  return [...saved, ...rest];
}

/**
 * سبب واحد قصير لكل أوردر — من الترتيب المقترح مش من الترتيب اللي المندوب
 * عمله بإيده. لو قدّم أوردر مش الأقدم، السبب لازم يفضل بيقول ليه التطبيق
 * كان مقترحه في المكان ده، مش يكدب ويقول «أقدم أوردر» وهو مش أقدم.
 *
 * وقاعدة تانية (main، ١٧ ديسمبر): «ما ينفعش تقول قريب منك وانت مش عارف
 * المسافة». «قريب منك» بتتحسب من **المسافة اللي المندوب شايفها جنبها**
 * (`km_from_courier`) مش من مسافة المحل للعميل، ولو دي مش معروفة مفيش سبب
 * «قريب منك». ولو مفيش سبب صادق، الأوردر ما بياخدش سبب خالص بدل سبب كذاب.
 */
export function planReasons(suggested: Order[]): Map<string, PlanReason> {
  const reasons = new Map<string, PlanReason>();
  const placedTimes = suggested.map((order) => new Date(order.placed_at ?? 0).getTime());
  const oldest = placedTimes.length > 0 ? Math.min(...placedTimes) : Number.POSITIVE_INFINITY;
  suggested.forEach((order, index) => {
    const fromCourier = Number(order.km_from_courier ?? NaN);
    if (index > 0 && Number.isFinite(fromCourier) && fromCourier <= 1.5) {
      reasons.set(order.id, 'قريب منك');
      return;
    }
    if (placedTimes[index] === oldest) {
      reasons.set(order.id, 'أقدم أوردر');
      return;
    }
    const previous = suggested[index - 1];
    if (previous && gapKm(previous, order) <= 2) {
      reasons.set(order.id, 'في نفس الاتجاه');
    }
    // مفيش سبب صادق → مفيش سطر سبب. الشاشة بتكتب الكود والمسافة وبس.
  });
  return reasons;
}

/** عدد الأوردرات بالعربي: ٢ أوردرين مش «٢ أوردرات». */
export function orderCountWord(n: number): string {
  if (n === 1) return 'أوردر';
  if (n === 2) return 'أوردرين';
  if (n >= 3 && n <= 10) return 'أوردرات';
  return 'أوردر';
}

/** ترتيب المندوب المحفوظ (صفوفه بس — RLS). بيرجع فاضي لو مفيش. */
export async function mySavedRoute(): Promise<string[]> {
  const { data, error } = await supabase
    .from('courier_route')
    .select('order_id, pos')
    .order('pos', { ascending: true });
  if (error) return [];
  return ((data ?? []) as { order_id: string }[]).map((row) => row.order_id);
}

/** بيحفظ ترتيب المندوب بإيده. مفيش تغيير حالة أوردر ولا فلوس. */
export async function saveMyRoute(orderIds: string[]): Promise<void> {
  if (orderIds.length === 0) return;
  const { error } = await supabase.rpc('courier_route_set', { p_order_ids: orderIds });
  if (error) throw new Error(error.message);
}

/**
 * «مش قادر أوصل» بعد ما يبقى الأكل في إيده. دي **مش** إلغاء: الأوردر بيفضل على
 * حالته، والمندوب بيفضل مسؤول عنه، والأوبس بتوصله رسالة فورًا وتقرر من شاشة
 * «حلّ الأوردر». الحالة والمندوب والفلوس ما بيتغيّروش.
 */
/**
 * صورة الأكل وقت «مش قادر أوصل» — شرط لقرار الأوبس (0354). بتربط الصورة
 * بالأوردر على السيرفر، وبنفس مسار صور الإثبات.
 */
export async function cantReachPhoto(orderId: string, path: string): Promise<void> {
  const { error } = await supabase.rpc('courier_cant_reach_photo', {
    p_order_id: orderId,
    p_path: path,
  });
  if (error) throw new Error(error.message);
}

export async function cantReach(orderId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('courier_cant_reach', {
    p_order_id: orderId,
    p_reason: reason,
  });
  if (!error) return;
  // زي flagDeliveryProblem: الفشل ما يبقاش نجاح. الشاشة تفضل مكانها والمندوب
  // يشوف إن البلاغ ما اتسجلش، بدل ما يمشي وهو فاكر إن الإدارة عرفت.
  await reportError({
    message: 'courier cant reach',
    screen: `basket/${orderId}`,
    note: `cant_reach (failed: ${error.message.slice(0, 80)})`,
    source: 'auto',
  });
  throw new Error(error.message);
}
