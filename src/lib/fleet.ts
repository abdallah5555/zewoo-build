import { supabase } from './supabase';

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export type Fleet = {
  id: string;
  captain_id: string;
  name: string | null;
  commission_bps: number;
  request_bps: number | null;
  requested_at: string | null;
  is_active: boolean;
  cuts_count: number;
  cut_total_cents: number;
  created_at: string;
  updated_at: string;
};

export type FleetMe = {
  fleet: Fleet;
  platform_commission_bps: number;
  drivers_count: number;
  orders_count: number;
};

export type FleetDriverRow = {
  courier_id: string;
  full_name: string | null;
  phone: string | null;
  orders: number;
  gross_cents: number;
  captain_cut_cents: number;
  platform_cut_cents: number;
  driver_net_cents: number;
};

export type FleetStatement = {
  fleet: Fleet;
  platform_commission_bps: number;
  from: string;
  to: string;
  drivers: FleetDriverRow[];
  days: { day: string; orders: number; gross_cents: number; captain_cut_cents: number }[];
  totals: { orders: number; gross_cents: number; captain_cut_cents: number; platform_cut_cents: number };
};

export type MyFleet =
  | { in_fleet: false }
  | {
      in_fleet: true;
      fleet_name: string | null;
      captain_name: string | null;
      commission_bps: number;
      platform_commission_bps: number;
      month_orders: number;
      month_gross_cents: number;
      month_captain_cut_cents: number;
      month_platform_cut_cents: number;
      month_net_cents: number;
    };

export const fleetMe = () => call<FleetMe>('fleet_me');
export const fleetSetRate = (bps: number) => call<{ ok: boolean }>('fleet_set_rate', { p_bps: bps });
// الكابتن بيطلب النسبة، والإدارة هي اللي بتعتمدها.
export const fleetRequestRate = (bps: number) => call<{ ok: boolean }>('fleet_request_rate', { p_bps: bps });
export const opsSetFleetRate = (fleetId: string, bps: number) =>
  call<{ ok: boolean }>('ops_set_fleet_rate', { p_fleet_id: fleetId, p_bps: bps });
export const fleetAddDriver = (phone: string) => call<{ ok: boolean }>('fleet_add_driver', { p_phone: phone });
export const fleetRemoveDriver = (courierId: string) =>
  call<{ ok: boolean }>('fleet_remove_driver', { p_courier_id: courierId });
/** السيرفر بيشيل المندوب بـ is_active=false مش بيمسحه، و fleet_add_driver
 *  بيعمل insert فبيصطدم بالمفتاح المكرر. بنرجّعه بتحديث الصف الموجود. */
export async function fleetReactivateDriver(courierId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('fleet_members')
    .update({ is_active: true, left_at: null })
    .eq('courier_id', courierId)
    .eq('is_active', false)
    .select('id');
  if (error) throw error;
  return Array.isArray(data) && data.length > 0;
}

export const fleetStatement = (from: string, to: string) =>
  call<FleetStatement>('fleet_statement', { p_from: from, p_to: to });
export const myFleet = () => call<MyFleet>('my_fleet');

/** النسبة المئوية من bps: 750 → ٧٫٥٪ */
export function bpsPercent(bps: number): string {
  const pct = bps / 100;
  // العلامة بتتقفل جوه LTR isolate عشان الرقم يفضل قبل ٪ في النص العربي
  return `\u2066${Number.isInteger(pct) ? pct : pct.toFixed(1)}٪\u2069`;
}

export type OpsFleetRow = {
  id: string;
  name: string | null;
  captain_name: string | null;
  captain_phone: string | null;
  commission_bps: number;
  is_active: boolean;
  drivers: number;
  delivered_orders: number;
  /** إجمالي اللي اتخصم من المندوبين في الأسطول ده (بالجنيه الصحيح). */
  cut_total_cents?: number;
  cuts_count?: number;
  /** النسبة اللي الكابتن طلبها ولسه مستنية اعتماد الأوبس. */
  request_bps?: number | null;
  created_at: string;
};

export type OpsFleets = { platform_commission_bps: number; fleets: OpsFleetRow[] };

export const opsFleets = () => call<OpsFleets>('ops_fleets');
