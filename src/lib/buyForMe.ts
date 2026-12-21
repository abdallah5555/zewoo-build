import { supabase } from './supabase';
import { newAttemptToken } from './orders';

// أوردر "هاتلي": العميل بيوصف محل مالوش حساب، والمندوب بيشتري منه.
// السيرفر هو اللي بيحسب السعر (أجرة التوصيل + خدمة الشراء)، الشاشة بتعرض بس.

export type BuyForMeItem = {
  name: string;
  unit_price_cents: number;
  quantity: number;
};

export type BuyForMeQuote = {
  ok: boolean;
  error?: string;
  zone_id?: string;
  straight_km?: number;
  chargeable_km?: number;
  delivery_fee_cents?: number;
  addon_cents?: number;
  basket_total_cents?: number;
  total_cents?: number;
};

export type BuyForMeDraft = {
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  shopLat: number;
  shopLng: number;
  addressText: string;
  lat: number;
  lng: number;
  notes: string;
  items: BuyForMeItem[];
};

export async function quoteBuyForMe(draft: BuyForMeDraft): Promise<BuyForMeQuote> {
  const { data, error } = await supabase.rpc('quote_buy_for_me', {
    p_shop_lat: draft.shopLat,
    p_shop_lng: draft.shopLng,
    p_lat: draft.lat,
    p_lng: draft.lng,
    p_items: draft.items,
  });
  if (error) throw new Error(error.message);
  return (data ?? { ok: false, error: 'UNKNOWN' }) as BuyForMeQuote;
}

export async function placeBuyForMe(draft: BuyForMeDraft, paymentMode: 'cash' | 'wallet') {
  const { data, error } = await supabase.rpc('place_buy_for_me', {
    p_shop_name: draft.shopName,
    p_shop_address: draft.shopAddress,
    p_shop_lat: draft.shopLat,
    p_shop_lng: draft.shopLng,
    p_shop_phone: draft.shopPhone,
    p_items: draft.items,
    p_address_text: draft.addressText,
    p_lat: draft.lat,
    p_lng: draft.lng,
    p_notes: draft.notes,
    p_payment_mode: paymentMode,
    // توكن المحاولة زي place_order: يمنع رفض الطلب اللي بعده في نفس الـ٥ ثواني،
    // ويمنع أوردر مكرر لو الشبكة قطعت والعميل داس تاني.
    p_client_token: newAttemptToken(),
  });
  if (error) throw new Error(error.message);
  return data as { id: string; code: string };
}
