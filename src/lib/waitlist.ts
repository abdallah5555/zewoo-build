import { supabase } from './supabase';

export type WaitlistResult = { ok: boolean; already: boolean; phone: string };
export type WaitlistSource = 'site' | 'account';

/** One number, one row. Pressing twice is not an error, it just says it is already there. */
export async function joinWaitlist(phone: string, source: WaitlistSource): Promise<WaitlistResult> {
  const { data, error } = await supabase.rpc('join_waitlist', { p_phone: phone, p_source: source });
  if (error) throw error;
  return data as WaitlistResult;
}

export type WaitlistRow = { phone: string; source: string; created_at: string };

export async function opsWaitlist(): Promise<{ count: number; rows: WaitlistRow[] }> {
  const { data, error } = await supabase.rpc('ops_waitlist');
  if (error) throw error;
  const raw = (data ?? {}) as { count?: number; rows?: WaitlistRow[] };
  return { count: raw.count ?? 0, rows: raw.rows ?? [] };
}
