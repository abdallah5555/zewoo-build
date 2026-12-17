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

export async function claimTransfer(orderId: string, reference: string): Promise<void> {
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
