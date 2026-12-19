import { supabase } from './supabase';
import type { HealthState } from './review';

export type OpsReady = {
  order_id: string;
  code: string;
  shops_count: number;
  delivery_fee_cents: number;
  total_cents: number;
  payment_mode: 'cash' | 'wallet';
  dropoff_address: string;
  /** اسم المنطقة من جدول zones، مش مستخرج من نص العنوان. */
  dropoff_zone?: string | null;
  /** لينك خريطة من إحداثيات الأوردر، لما السيرفر يبعته. */
  dropoff_map_url?: string | null;
  needs_help: boolean;
  /** أوردر تجريبي: بيتخفي من اللوحة افتراضيًا. */
  is_test?: boolean;
  waiting_minutes: number;
};

export type OpsRoad = {
  order_id: string;
  code: string;
  status: string;
  shops_count: number;
  delivery_fee_cents: number;
  dropoff_address: string;
  dropoff_zone?: string | null;
  dropoff_map_url?: string | null;
  courier_name: string | null;
  needs_help: boolean;
  /** أوردر تجريبي: بيتخفي من اللوحة افتراضيًا. */
  is_test?: boolean;
};

export type OpsCourier = {
  is_test?: boolean;
  profile_id: string;
  name: string;
  is_available: boolean;
  active_stops: number;
  capacity_stops: number;
  cash_in_hand_cents: number;
  rating_avg: number | string;
  deliveries_today: number;
};

export type OpsShop = {
  shop_id: string;
  name: string;
  is_open: boolean;
  waiting_orders: number;
};

export type OpsBoard = {
  /** عدادات الحقيقي بس — التجريبي بيتحسب لوحده في test_counts. */
  counts: {
    placed: number;
    confirmed: number;
    ready: number;
    on_the_road: number;
    needs_help: number;
    delivered_today: number;
  };
  test_counts?: {
    placed: number;
    confirmed: number;
    ready: number;
    on_the_road: number;
    needs_help: number;
    delivered_today: number;
  };
  money: { cash_in_hand_cents: number; earnings_today_cents: number };
  ready: OpsReady[];
  on_the_road: OpsRoad[];
  couriers: OpsCourier[];
  shops: OpsShop[];
};

/**
 * الأوردرات اللي لسه مستنية المحلات (placed/confirmed). اللوحة بتعدّها بس مش
 * بتعرضها، فمندوب اتأخر في الاستلام أو محل ما ردّش بيبقوا غير مرئيين للأوبس.
 */
export async function opsWaitingOnShops(): Promise<
  { order_id: string; code: string; status: string; placed_at: string; dropoff_address: string; zone: string | null; is_test?: boolean }[]
> {
  const { data, error } = await supabase
    .from('orders')
    .select('id, code, status, placed_at, delivery_address_text, is_test, zones(name)')
    .in('status', ['placed', 'confirmed'])
    .order('placed_at', { ascending: true })
    .limit(30);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row: any) => ({
    order_id: row.id,
    is_test: !!row.is_test,
    code: row.code,
    status: row.status,
    placed_at: row.placed_at,
    dropoff_address: row.delivery_address_text ?? '',
    zone: row.zones?.name ?? null,
  }));
}

/** One call for the whole board. Runs the dispatch sweep on the server. */
export async function opsBoard(): Promise<OpsBoard> {
  const { data, error } = await supabase.rpc('ops_board');
  if (error) throw new Error(error.message);
  return data as OpsBoard;
}

export async function opsAssign(orderId: string, courierId: string): Promise<void> {
  const { error } = await supabase.rpc('ops_assign_order', {
    p_order_id: orderId,
    p_courier_id: courierId,
  });
  if (error) throw new Error(error.message);
}

export async function opsCancel(orderId: string, note: string): Promise<void> {
  const { error } = await supabase.rpc('ops_cancel_order', { p_order_id: orderId, p_note: note });
  if (error) throw new Error(error.message);
}

/**
 * Cancelling after the courier has the order. The normal cancel refuses at that
 * point, so this is the ops override: a reason is required and the money follows
 * the rules in the database (courier fee, shop cash, wallet refund).
 */
export async function opsForceCancel(
  orderId: string,
  note: string,
  payCourierFee = true,
  cashReturned = false,
): Promise<void> {
  const { error } = await supabase.rpc('ops_force_cancel_order', {
    p_order_id: orderId,
    p_note: note,
    p_pay_courier_fee: payCourierFee,
    p_cash_returned: cashReturned,
  });
  if (error) throw new Error(error.message);
}

export async function opsClearHelp(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('ops_clear_needs_help', { p_order_id: orderId });
  if (error) throw new Error(error.message);
}

/** Pays a courier back for a shop he paid in cash on an order that then got cancelled. */
export async function opsReimburseCancelled(courierId: string): Promise<number> {
  const { data, error } = await supabase.rpc('ops_reimburse_cancelled_pickups', { p_courier_id: courierId });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/**
 * The courier's cash position, from the one expression the courier's own home
 * tile reads. Two screens computing the same man's balance from two different
 * sums is how they drift apart: this page used to add the rows the courier
 * collected and never subtract the shops he paid, so it showed 45 he did not
 * owe while his own tile showed 0.
 */
export async function courierOpenCash(profileId: string): Promise<number> {
  const { data, error } = await supabase.rpc('courier_open_cash_cents', { p_profile_id: profileId });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export async function opsSettle(courierId: string): Promise<void> {
  const { error } = await supabase.rpc('ops_settle_courier_cash', { p_courier_id: courierId });
  if (error) throw new Error(error.message);
}

export async function opsSetShopOpen(shopId: string, open: boolean): Promise<void> {
  const { error } = await supabase.rpc('ops_set_shop_open', { p_shop_id: shopId, p_open: open });
  if (error) throw new Error(error.message);
}

export type ReviewDoc = {
  id: string;
  kind: string;
  status: string;
  path: string | null;
  note: string | null;
  uploaded_at?: string | null;
};
export type ReviewShop = {
  id: string;
  is_test?: boolean;
  name: string;
  category: string | null;
  review_status: string;
  review_note: string | null;
  phone: string | null;
  address_text: string;
  wallet_number: string | null;
  profile_id: string;
  full_name: string | null;
  owner_phone: string | null;
  number_confirmed: boolean;
  number_proven_by?: string | null;
  number_confirmed_at?: string | null;
  confirmed_by_name?: string | null;
  documents: ReviewDoc[];
  required?: string[];
};
export type ReviewCourier = {
  is_test?: boolean;
  vehicle_model?: string | null;
  profile_id: string;
  vehicle_type: string;
  review_status: string;
  review_note: string | null;
  full_name: string | null;
  owner_phone: string | null;
  number_confirmed: boolean;
  number_proven_by?: string | null;
  number_confirmed_at?: string | null;
  confirmed_by_name?: string | null;
  documents: ReviewDoc[];
  required?: string[];
};
export type ReviewReset = { phone: string; count: number; latest: string; note: string | null };
export type OpsReview = { shops: ReviewShop[]; couriers: ReviewCourier[]; resets: ReviewReset[] };

export type UnverifiedNumberRow = {
  profile_id: string;
  full_name: string | null;
  phone: string | null;
  role: 'customer' | 'courier' | 'shop' | 'cook' | string;
  review_status: string | null;
  signed_up_at: string;
  active_orders: number;
  last_order_at: string | null;
  is_test?: boolean;
};

/**
 * طابور الأرقام اللي لسه ما اتأكدتش — للعلم بس. من ٧٣ مفيش أي شرط على رقم
 * العميل: بيطلب من أول مرة وبعدد مفتوح. القايمة دي بتخلّي الإدارة تعرف مين
 * محتاج تأكيد من غير ما حد يوقف.
 */
export async function opsUnverifiedNumbers(): Promise<UnverifiedNumberRow[]> {
  const { data, error } = await supabase.rpc('ops_unverified_numbers');
  if (error) throw new Error(error.message);
  return (data ?? []) as UnverifiedNumberRow[];
}

export async function opsReviewQueue(): Promise<OpsReview> {
  const { data, error } = await supabase.rpc('ops_review_queue');
  if (error) throw new Error(error.message);
  return data as OpsReview;
}

export async function opsSetReview(
  kind: 'shop' | 'courier',
  id: string,
  status: 'pending' | 'approved' | 'rejected',
  note: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('ops_set_review', {
    p_kind: kind,
    p_id: id,
    p_status: status,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}

/** One document, one verdict. The account's own state follows from these. */
export async function opsSetDocumentReview(
  documentId: string,
  status: 'approved' | 'rejected',
  note: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('ops_set_document_review', {
    p_document_id: documentId,
    p_status: status,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}

export async function opsConfirmNumber(profileId: string, confirmed: boolean): Promise<void> {
  const { error } = await supabase.rpc('ops_confirm_number', {
    p_profile_id: profileId,
    p_confirmed: confirmed,
  });
  if (error) throw new Error(error.message);
}

/**
 * اطلب المستند: بتبعت إشعار لصاحب الحساب باللي ناقص، والرد بيقول الناقص
 * بالعربي وعدد الأجهزة اللي وصلها. صفر معناه مفيش تليفون مسجّل — والشاشة
 * لازم تقول ده للأوبس بدل ما تقول «تم» على حاجة ما وصلتش.
 */
export async function opsRequestDocument(
  kind: 'shop' | 'courier',
  id: string,
): Promise<{ missing: string[]; labels: string; pushed: number }> {
  const { data, error } = await supabase.rpc('ops_request_document', { p_kind: kind, p_id: id });
  if (error) throw new Error(error.message);
  const res = (data ?? {}) as { missing?: string[]; missing_labels?: string; pushed?: number };
  return {
    missing: Array.isArray(res.missing) ? res.missing : [],
    labels: res.missing_labels ?? '',
    pushed: Number(res.pushed ?? 0),
  };
}

/** Ops confirms by hand, usually after a phone call. The record says who did it. */
export async function opsConfirmNumberByCall(profileId: string): Promise<void> {
  const { error } = await supabase.rpc('ops_confirm_number_by_call', { p_profile_id: profileId });
  if (error) throw new Error(error.message);
}

export async function opsResolveReset(id: string): Promise<void> {
  const { error } = await supabase.rpc('ops_resolve_reset', { p_id: id });
  if (error) throw new Error(error.message);
}

/** Closes every open request from one number, which is one card in the queue. */
export async function opsResolveResets(phone: string): Promise<void> {
  const { error } = await supabase.rpc('ops_resolve_resets', { p_phone: phone });
  if (error) throw new Error(error.message);
}

/**
 * «محتاج تسوية»: أوردرات اتلغت وفيها فلوس لسه مفتوحة في cash_ledger.
 * قراية بس — مفيش أي دالة هنا بتغيّر حالة ولا بتحرّك فلوس. القرار قراره.
 */
export type NeedsSettlement = {
  order_id: string;
  code: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
  open_cents: number;
  open_rows: number;
  courier_id: string | null;
  shops: string | null;
};

export async function opsNeedsSettlement(): Promise<NeedsSettlement[]> {
  const { data, error } = await supabase.rpc('ops_needs_settlement');
  if (error) throw new Error(error.message);
  return (data ?? []) as NeedsSettlement[];
}

/**
 * تفصيل الصفوف المفتوحة: مين دفع لمين وبكام.
 * courier_paid_shop = مندوب دفع للمحل، courier_collected_customer = مندوب قبض
 * من العميل. الصفوف دي هي اللي بتحدد مين مدين لمين.
 */
export type SettlementRow = {
  order_id: string;
  kind: string;
  amount_cents: number;
  status: string;
  courier_id: string | null;
  shop_id: string | null;
};

export async function opsSettlementRows(orderIds: string[]): Promise<SettlementRow[]> {
  const ids = [...new Set(orderIds.filter(Boolean))];
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('cash_ledger')
    .select('order_id, kind, amount_cents, status, courier_id, shop_id')
    .in('order_id', ids)
    .eq('status', 'open')
    .in('kind', ['courier_paid_shop', 'courier_collected_customer']);
  if (error) throw new Error(error.message);
  return (data ?? []) as SettlementRow[];
}

/**
 * الشهادة الصحية للمطابخ البيتية — قراية بس. بترجّع كل مطبخ بيتي وحالة شهادته
 * والمهلة اللي فاضلة، عشان الأوبس تشوف مين داخل على إيقاف قبل ما يدخل.
 * المصدر `ops_health_certificates()` وبترفض لغير الأوبس.
 */
export type HealthRow = {
  shop_id: string;
  name: string;
  phone: string | null;
  review_status: string | null;
  grace_ends_on: string | null;
  days_left: number | null;
  health: HealthState;
  is_test?: boolean;
};

export async function opsHealthCertificates(): Promise<HealthRow[]> {
  const { data, error } = await supabase.rpc('ops_health_certificates');
  if (error) throw new Error(error.message);
  return (data ?? []) as HealthRow[];
}

/**
 * صفوف دفتر الكاش المفتوحة — قراية بس. الأوبس تختار صف واحد وتقفله بسبب،
 * بدل النسخة الجماعية اللي بتقفل كل صفوف مندوب مرة واحدة.
 */
export type OpenLedgerRow = {
  id: string;
  kind: string;
  amount_cents: number;
  created_at: string;
  note: string | null;
  order_id: string | null;
  order_code: string | null;
  order_status: string | null;
  courier_id: string | null;
  courier_name: string | null;
  shop_name: string | null;
  is_test?: boolean;
};

export const LEDGER_KIND_AR: Record<string, string> = {
  courier_paid_shop: 'مندوب دفع للمحل',
  courier_collected_customer: 'مندوب قبض من العميل',
  courier_collected_delivery: 'مندوب قبض أجرة التوصيل',
  courier_delivery_earning: 'أجر توصيل مستحق للمندوب',
};

export async function opsOpenLedgerRows(limit = 100): Promise<OpenLedgerRow[]> {
  const { data, error } = await supabase.rpc('ops_open_ledger_rows', { p_limit: limit });
  if (error) throw new Error(error.message);
  return (data ?? []) as OpenLedgerRow[];
}

/**
 * أسباب علامة «محتاج تدخّل» للأوردرات الحية. قراية بس.
 *
 * السبب مكتوب على الأوردر وقت ما اترفعت العلامة (عميل مش بيرد، مندوب مش قادر
 * يوصل…)، واللوحة كانت بتعرض الأوردر من غير السبب، فاللي بيتصل بالمحل ما
 * يعرفش يقول إيه. فشل النداء ما بيوقفش اللوحة — بيرجع فاضي.
 */
export async function opsHelpReasons(): Promise<Record<string, string>> {
  const { data, error } = await supabase
    .from('orders')
    .select('id, needs_help_reason')
    .eq('needs_help', true)
    .in('status', ['placed', 'confirmed', 'ready', 'assigned', 'picking_up', 'delivering']);
  if (error) throw new Error(error.message);
  const map: Record<string, string> = {};
  for (const row of (data ?? []) as { id: string; needs_help_reason: string | null }[]) {
    if (row.needs_help_reason) map[row.id] = row.needs_help_reason;
  }
  return map;
}

/** إزاي الفلوس رجعت — إجباري عند قفل صف في الدفتر (0325). */
export type SettleHow = 'shop_returned_courier' | 'courier_own_pocket' | 'platform_borne';

export const SETTLE_HOW_AR: { id: SettleHow; label: string }[] = [
  { id: 'shop_returned_courier', label: 'المحل رجّع كاش للمندوب' },
  { id: 'courier_own_pocket', label: 'المندوب دفع من جيبه' },
  { id: 'platform_borne', label: 'المنصة تحمّلت' },
];

/** إغلاق صف واحد: السبب وإزاي الفلوس رجعت إجباريين، وsettled_by بيتكتب من السيرفر. */
export async function opsSettleLedgerRow(id: string, note: string, how: SettleHow): Promise<void> {
  const { error } = await supabase.rpc('ops_settle_ledger_row', { p_ledger_id: id, p_note: note, p_how: how });
  if (error) throw new Error(error.message);
}

/** فلوس أوردر «مش قادر أوصل» — الأرقام اللي قرار الأوبس بيتكتب بيها. */
export type OrderCash = {
  shop_return_cents: number;
  customer_refund_cents: number;
  delivery_fee_cents: number;
};

export async function opsOrderCash(orderId: string): Promise<OrderCash> {
  const { data, error } = await supabase
    .from('cash_ledger')
    .select('kind, amount_cents, status')
    .eq('order_id', orderId)
    .eq('status', 'open');
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Array<{ kind: string; amount_cents: number }>;
  const sum = (kind: string) => rows.filter((r) => r.kind === kind).reduce((n, r) => n + r.amount_cents, 0);
  return {
    shop_return_cents: sum('courier_paid_shop'),
    customer_refund_cents: sum('courier_collected_customer'),
    delivery_fee_cents: sum('courier_delivery_earning'),
  };
}

/** قرار الأوبس التالت: دين على العميل (المندوب ياخد الأكل، مفيش تعويض من المنصة). */
export async function opsResolveCustomerDebt(orderId: string, note: string): Promise<void> {
  const { error } = await supabase.rpc('ops_resolve_customer_debt', {
    p_order_id: orderId,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}

/** شرطين عبدالله لقرار الدين: صورة الأكل، وتأكيد المحل إنه رفض يستلم. */
export async function opsCantReachEvidence(
  orderId: string,
): Promise<{ photo: boolean; refused: boolean }> {
  const { data, error } = await supabase
    .from('orders')
    .select('cant_reach_photo_path, return_refused_at')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = (data ?? {}) as { cant_reach_photo_path?: string | null; return_refused_at?: string | null };
  return { photo: !!row.cant_reach_photo_path, refused: !!row.return_refused_at };
}

/** قرار الأوبس في «المندوب مش قادر يوصّل» (0321). */
export async function opsResolveCantReach(
  orderId: string,
  decision: 'return_to_shop' | 'deliver_tomorrow',
  note: string,
): Promise<void> {
  const { error } = await supabase.rpc('ops_resolve_cant_reach', {
    p_order_id: orderId,
    p_decision: decision,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}
