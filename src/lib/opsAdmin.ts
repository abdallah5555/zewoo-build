import { supabase } from './supabase';

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export type OpsOrderRow = {
  id: string; code: string; status: string; kind: string;
  customer_name: string | null; customer_phone: string | null;
  courier_name: string | null; courier_phone: string | null;
  shops: string; items_count: number;
  basket_total_cents: number; delivery_fee_cents: number; total_cents: number;
  payment_mode: string | null; needs_help: boolean; source: string;
  created_at: string; delivered_at: string | null;
};

export type OpsShopRow = {
  id: string; name: string; category: string | null; is_open: boolean; phone: string | null;
  address_text: string | null; review_status: string; rating_avg: number; rating_count: number;
  orders_count: number; products_count: number; members_count: number; is_test?: boolean; created_at: string;
};

export type OpsCourierRow = {
  profile_id: string; full_name: string | null; phone: string | null; is_available: boolean;
  review_status: string; rating_avg: number; rating_count: number; capacity_stops: number;
  // أسماء الأعمدة دي بتاعة ops_couriers() الحالية (0123): open_cash_cents و
  // active_orders و earnings_open_cents. قبل كده الشاشة كانت بتقرا أسماء قديمة
  // فكانت بتطلع "undefined" في «سلات شغالة» وصفر في الكاش.
  open_cash_cents: number; cancelled_debt_cents: number; earnings_open_cents: number; earnings_settled_cents: number;
  is_suspended: boolean;
  active_orders: number; delivered_orders: number; last_seen_at: string | null; created_at: string;
  availability_changed_at?: string | null;
};

export type OpsCustomerRow = {
  id: string; full_name: string | null; phone: string | null; number_confirmed: boolean;
  orders_count: number; delivered_count: number; spend_cents: number;
  rating_avg: number; rating_count: number; created_at: string;
};

export type OpsLedgerRow = {
  id: string; order_id: string | null; order_code: string | null; kind: string;
  amount_cents: number; status: string; shop_name: string | null; courier_name: string | null;
  note: string | null; created_at: string; settled_at: string | null;
};

export type OpsRatingRow = {
  kind: string; order_id: string | null; order_code: string | null; stars: number;
  note: string | null; target_name: string | null; rater_name: string | null; created_at: string;
};

export type OpsChatRow = {
  id: string; author_role: string | null; author_name: string | null; body: string | null;
  image_path: string | null; created_at: string;
};

export const opsOrders = (p_status?: string | null, p_search?: string | null) =>
  call<OpsOrderRow[]>('ops_orders', { p_status: p_status ?? null, p_search: p_search ?? null });

export const opsOrderDetail = (id: string) => call<any>('ops_order_detail', { p_order_id: id });
export const opsShops = (search?: string | null) => call<OpsShopRow[]>('ops_shops', { p_search: search ?? null });
export const opsShopDetail = (id: string) => call<any>('ops_shop_detail', { p_shop_id: id });
export const opsCouriers = () => call<OpsCourierRow[]>('ops_couriers');
export const opsReimburseCancelled = (id: string) => call<number>('ops_reimburse_cancelled_pickups', { p_courier_id: id });

export type OpsZoneRow = {
  id: string; name: string; is_active: boolean; opens_at: string; closes_at: string;
  courier_cash_limit_cents: number; shops_count: number;
};
export const opsZones = () => call<OpsZoneRow[]>('ops_zones');
export const opsZoneSetCashLimit = (id: string, cents: number) =>
  call<void>('ops_zone_set_cash_limit', { p_zone_id: id, p_cents: cents });
export const opsCourierDetail = (id: string) => call<any>('ops_courier_detail', { p_courier_id: id });
export const opsCustomers = (search?: string | null) => call<OpsCustomerRow[]>('ops_customers', { p_search: search ?? null });
export const opsCustomerDetail = (id: string) => call<any>('ops_customer_detail', { p_customer_id: id });
export const opsLedger = () => call<OpsLedgerRow[]>('ops_ledger', {});
export const opsRatings = () => call<OpsRatingRow[]>('ops_ratings', {});
export const opsOrderChat = (id: string) => call<OpsChatRow[]>('ops_order_chat', { p_order_id: id });
export const opsStopCourier = (id: string, stop: boolean, reason?: string | null) =>
  call<void>('ops_stop_courier', { p_courier_id: id, p_stop: stop, p_reason: reason ?? null });

export type OpsApplicationDoc = {
  kind: string; status: string; path: string | null; note: string | null; uploaded_at: string | null;
};

export type OpsCourierApplication = {
  id: string; profile_id: string; vehicle_type: string; area: string | null;
  status: string; note: string | null;
  created_at: string; submitted_at: string | null; decided_at: string | null;
  full_name: string | null; phone: string | null; number_confirmed: boolean;
  required: string[]; documents: OpsApplicationDoc[];
};

export const opsCourierApplications = () =>
  call<OpsCourierApplication[]>('ops_courier_applications');

export const opsDecideCourierApplication = (id: string, approve: boolean, note?: string | null) =>
  call<{ ok: boolean; status: string }>('ops_decide_courier_application', {
    p_id: id,
    p_approve: approve,
    p_note: note ?? null,
  });

export type OpsRefundRow = {
  order_shop_id: string; code: string; shop_id: string | null; shop_name: string | null;
  wallet_number: string | null; customer_name: string | null; customer_phone: string | null;
  amount_cents: number; since: string | null;
};

export type OpsRefunds = { owed: OpsRefundRow[]; returned: OpsRefundRow[] };

export const opsRefunds = () => call<OpsRefunds>('ops_refunds', {});
export const opsMarkRefundReturned = (orderShopId: string) =>
  call<void>('ops_mark_refund_returned', { p_order_shop_id: orderShopId });
