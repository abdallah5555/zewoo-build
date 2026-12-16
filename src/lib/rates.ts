import { supabase } from './supabase';

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export type DiscountCode = {
  id: string;
  code: string;
  percent_bps: number;
  max_uses: number | null;
  uses: number;
  customers: number;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
};

export type OpsRates = {
  order_commission_enabled: boolean;
  order_commission_bps: number;
  captain_commission_enabled: boolean;
  captain_commission_bps: number;
  discount_on_delivery_only: boolean;
  codes: DiscountCode[];
};

export const opsRates = () => call<OpsRates>('ops_rates');

export const opsSetRates = (p: {
  order_enabled: boolean;
  order_bps: number;
  captain_enabled: boolean;
  captain_bps: number;
}) =>
  call<{ ok: boolean }>('ops_set_rates', {
    p_order_enabled: p.order_enabled,
    p_order_bps: p.order_bps,
    p_captain_enabled: p.captain_enabled,
    p_captain_bps: p.captain_bps,
  });

export const opsSaveDiscountCode = (p: {
  id: string | null;
  code: string;
  percent_bps: number;
  max_uses: number | null;
  expires_at: string | null;
  is_active: boolean;
}) =>
  call<{ ok: boolean; id: string }>('ops_save_discount_code', {
    p_id: p.id,
    p_code: p.code,
    p_percent_bps: p.percent_bps,
    p_max_uses: p.max_uses,
    p_expires_at: p.expires_at,
    p_is_active: p.is_active,
  });

export const opsDeleteDiscountCode = (id: string) =>
  call<{ ok: boolean }>('ops_delete_discount_code', { p_id: id });
