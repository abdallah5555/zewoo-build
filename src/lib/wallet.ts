import { supabase } from './supabase';

/**
 * المحفظة: قراية بس. المصدر `wallet_entries` عن طريق `my_wallet()` (هجرة 0292)
 * — نفس الشكل للمندوب والعميل والمحل. مفيش أي كتابة من التطبيق، والشاشة
 * بتفضل مقفولة لحد `active` ما يبقى true (wallet_is_open → ١ مارس).
 */
export type WalletEntry = {
  id: string;
  kind: string;
  amount_cents: number;
  direction: number;
  rate_bps: number | null;
  order_id: string | null;
  order_code: string | null;
  note: string | null;
  created_at: string;
};

export type MyWallet = {
  wallet: 'courier' | 'customer' | 'shop' | null;
  active: boolean;
  starts_on?: string | null;
  balance_cents: number;
  entries: WalletEntry[];
};

export async function myWallet(): Promise<MyWallet | null> {
  const { data, error } = await supabase.rpc('my_wallet', { p_limit: 20 });
  if (error) return null;
  return (data ?? null) as MyWallet | null;
}

/** اسم النوع بالعربي، من غير أي حساب فلوس — عرض بس. */
export function walletKindLabel(kind: string): string {
  const map: Record<string, string> = {
    service_fee: 'رسوم خدمة',
    trip_earning: 'أجرة مشوار',
    delivery_earning: 'أجرة توصيل',
    promo: 'هدية',
    gift: 'هدية',
    credit: 'رصيد',
    discount: 'خصم',
    subscription: 'اشتراك',
    refund: 'استرداد',
    adjustment: 'تسوية',
  };
  return map[kind] ?? kind;
}
