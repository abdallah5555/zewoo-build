import { supabase } from './supabase';

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export type ShopSubscriptionRow = {
  shop_id: string;
  name: string;
  is_open: boolean;
  subscribed: boolean;
  expires_at: string | null;
  started_at: string | null;
  is_active: boolean;
  days_left: number | null;
};

export type ShopSubscriptions = {
  enabled: boolean;
  price_cents: number;
  period_days: number;
  shops: ShopSubscriptionRow[];
};

export const opsShopSubscriptions = () => call<ShopSubscriptions>('ops_shop_subscriptions');

export const opsSetSubscriptionSettings = (p: { enabled: boolean; price_cents: number; period_days: number }) =>
  call<{ ok: boolean }>('ops_set_subscription_settings', {
    p_enabled: p.enabled,
    p_price_cents: p.price_cents,
    p_period_days: p.period_days,
  });

export const opsSetShopSubscription = (p: { shop_id: string; expires_at: string; is_active: boolean }) =>
  call<{ ok: boolean }>('ops_set_shop_subscription', {
    p_shop_id: p.shop_id,
    p_expires_at: p.expires_at,
    p_is_active: p.is_active,
  });
