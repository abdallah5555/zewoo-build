import { supabase } from './supabase';

export type DistributorEarnings = {
  distributor_id: string;
  code: string;
  people: number;
  orders_share_cents: number;
  subscription_share_cents: number;
  total_cents: number;
  payable: boolean;
  note: string | null;
};

export type OpsDistributor = {
  id: string;
  code: string;
  display_name: string | null;
  profile_phone: string | null;
  is_active: boolean;
  order_share_bps: number;
  subscription_share_bps: number;
  people: number;
  people_names: string[];
  earnings: DistributorEarnings | null;
  paid_total_cents: number;
  last_paid_at: string | null;
  last_paid_cents: number | null;
};

export async function opsDistributors(): Promise<OpsDistributor[]> {
  const { data, error } = await supabase.rpc('ops_distributors');
  if (error) throw new Error(error.message);
  return (data ?? []) as OpsDistributor[];
}

export async function opsMarkDistributorPaid(id: string, amountCents: number, note: string): Promise<void> {
  const { error } = await supabase.rpc('ops_mark_distributor_paid', {
    p_distributor_id: id,
    p_amount_cents: amountCents,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}

/** الكود اللي الشخص جه بيه: بيتقفل وقت التسجيل ومش بيتغير. */
export async function claimDistributorCode(code: string): Promise<{ distributor_id: string | null }> {
  const { data, error } = await supabase.rpc('claim_distributor_code', { p_code: code });
  if (error) throw new Error(error.message);
  return (data ?? { distributor_id: null }) as { distributor_id: string | null };
}
