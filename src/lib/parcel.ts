import { supabase } from './supabase';
import { newAttemptToken } from './orders';

// "وصلي": طرد من نقطة استلام لعنوان. السيرفر بيحسب أجرة التوصيل بس، من غير
// أي إضافة، وبنفس قواعد المسافة.

export type ParcelQuote = {
  ok: boolean;
  error?: string;
  zone_id?: string;
  straight_km?: number;
  chargeable_km?: number;
  delivery_fee_cents?: number;
  total_cents?: number;
};

export type ParcelDraft = {
  label: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  description: string;
  addressText: string;
  lat: number;
  lng: number;
  notes: string;
};

export async function quoteParcel(
  pickupLat: number,
  pickupLng: number,
  lat: number,
  lng: number,
): Promise<ParcelQuote> {
  const { data, error } = await supabase.rpc('quote_parcel', {
    p_pickup_lat: pickupLat,
    p_pickup_lng: pickupLng,
    p_lat: lat,
    p_lng: lng,
  });
  if (error) throw new Error(error.message);
  return (data ?? { ok: false, error: 'UNKNOWN' }) as ParcelQuote;
}

export async function placeParcel(draft: ParcelDraft) {
  const { data, error } = await supabase.rpc('place_parcel', {
    p_pickup_label: draft.label,
    p_pickup_address: draft.pickupAddress,
    p_pickup_lat: draft.pickupLat,
    p_pickup_lng: draft.pickupLng,
    p_description: draft.description,
    p_address_text: draft.addressText,
    p_lat: draft.lat,
    p_lng: draft.lng,
    p_notes: draft.notes,
    // توكن المحاولة: من غيره حارس الـ٥ ثواني كان بيرفض أي طلب تاني بعد طلب
    // قبله مباشرة (روح اطلبلي وبعدها وصلي مثلًا).
    p_client_token: newAttemptToken(),
  });
  if (error) throw new Error(error.message);
  return data as { id: string; code: string };
}
