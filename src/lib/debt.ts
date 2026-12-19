import { supabase } from './supabase';

/** الدين اللي على العميل: قراءة بس، من الدالة اللي بتقرا صفوفه هو. */
export type CustomerDebt = {
  remaining_cents: number;
  debts: {
    id: string;
    order_code: string | null;
    original_cents: number;
    remaining_cents: number;
    installments_left: number;
    created_at: string;
  }[];
};

export async function myDebt(): Promise<CustomerDebt> {
  const { data, error } = await supabase.rpc('customer_my_debt');
  if (error) throw new Error(error.message);
  return (data ?? { remaining_cents: 0, debts: [] }) as CustomerDebt;
}
