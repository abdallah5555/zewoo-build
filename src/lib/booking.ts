import { supabase } from './supabase';

/**
 * الحجز المسبق بتحويل — واجهة العميل.
 *
 * القاعدة (١٧ ديسمبر): المطبخ البيتي بيطبخ لما الطلب ييجي، فالوقت بيتفق عليه
 * قبل. التحويل بين العميل والمطبخ **مباشرة**: المنصة مش وسيط ومش ضامن، وده
 * لازم يتقال للعميل قبل ما يحوّل، مش في الشروط الصغيرة.
 */

export type BookingSlot = {
  slot_id: string;
  day: string;
  from_time: string;
  to_time: string;
  capacity: number;
  taken: number;
  left: number;
};

export type BookingOptions = {
  shop_id: string | null;
  shop_name: string | null;
  seller_kind: string | null;
  wallet_number: string | null;
  scheduled_for: string | null;
  schedule_slot_id: string | null;
  transfer_state: 'none' | 'claimed' | 'confirmed' | 'expired';
  slots: BookingSlot[];
};

export async function bookingOptions(orderId: string): Promise<BookingOptions | null> {
  const { data, error } = await supabase.rpc('order_booking_options', { p_order_id: orderId });
  if (error) return null;
  return (data as BookingOptions | null) ?? null;
}

export async function bookSlot(orderId: string, slotId: string): Promise<void> {
  const { error } = await supabase.rpc('customer_book_slot', { p_order_id: orderId, p_slot_id: slotId });
  if (error) throw new Error(error.message);
}

export async function claimBookingTransfer(orderId: string, reference: string): Promise<void> {
  const { error } = await supabase.rpc('transfer_claim', {
    p_order_id: orderId,
    p_reference: reference,
  });
  if (error) throw new Error(error.message);
}

/** «٥:٠٠ م» من «17:00» — بنكتبها بالعربي عشان تبقى مقروءة على التليفون. */
export function slotClock(time: string): string {
  const [hRaw, m] = time.split(':');
  const h = Number(hRaw);
  const suffix = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
}

/** «النهاردة» / «بكرة» / «الجمعة ١٩ ديسمبر» — يوم الحجز بلغة الناس. */
export function slotDay(day: string): string {
  const target = new Date(`${day}T00:00:00`);
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((target.getTime() - startOfToday.getTime()) / 86400000);
  if (diff === 0) return 'النهاردة';
  if (diff === 1) return 'بكرة';
  return target.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
}

// ── ناحية المطبخ ───────────────────────────────────────────────────────────

export type ShopSlot = {
  id: string;
  day: string;
  from_time: string;
  to_time: string;
  capacity: number;
  is_open: boolean;
};

export async function myShopSlots(shopId: string): Promise<ShopSlot[]> {
  const { data, error } = await supabase
    .from('shop_slots')
    .select('id, day, from_time, to_time, capacity, is_open')
    .eq('shop_id', shopId)
    .gte('day', new Date().toISOString().slice(0, 10))
    .order('day')
    .order('from_time');
  if (error) throw new Error(error.message);
  return (data ?? []) as ShopSlot[];
}

export async function addSlot(input: {
  shopId: string;
  day: string;
  fromTime: string;
  toTime: string;
  capacity: number;
}): Promise<void> {
  const { error } = await supabase.from('shop_slots').insert({
    shop_id: input.shopId,
    day: input.day,
    from_time: input.fromTime,
    to_time: input.toTime,
    capacity: input.capacity,
  });
  if (error) throw new Error(error.message);
}

export async function removeSlot(slotId: string): Promise<void> {
  const { error } = await supabase.from('shop_slots').delete().eq('id', slotId);
  if (error) throw new Error(error.message);
}

export type PendingTransfer = {
  order_id: string;
  code: string | null;
  reference: string | null;
  claimed_at: string;
  expires_at: string;
  state: 'claimed' | 'confirmed' | 'expired';
};

/** التحويلات اللي مستنية تأكيد من المطبخ. */
export async function shopPendingTransfers(shopId: string): Promise<PendingTransfer[]> {
  const { data, error } = await supabase
    .from('order_transfers')
    // الكود من صف التحويل نفسه (0317): صاحب المحل مسموح له يقرا التحويل،
    // ومش مسموح له يقرا الأوردر، فربط orders(code) كان بيرجع فاضي وبنكتب «#—».
    .select('order_id, order_code, reference, claimed_at, expires_at, state')
    .eq('shop_id', shopId)
    .eq('state', 'claimed')
    .order('claimed_at');
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Array<Record<string, any>>).map((row) => ({
    order_id: row.order_id,
    code: row.order_code ?? null,
    reference: row.reference ?? null,
    claimed_at: row.claimed_at,
    expires_at: row.expires_at,
    state: row.state,
  }));
}

export async function confirmTransfer(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('transfer_confirm', { p_order_id: orderId });
  if (error) throw new Error(error.message);
}

export async function markTransferNotReceived(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('transfer_not_received', { p_order_id: orderId });
  if (error) throw new Error(error.message);
}
