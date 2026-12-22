import { supabase } from './supabase';

/**
 * مصاريف المندوب: الأرقام كلها من `courier_fee_state` على السيرفر.
 * مفيش حساب فلوس في التطبيق — الشاشة بتعرض اللي السيرفر قاله بالحرف.
 */
export type CourierFeeState = {
  active: boolean;
  fee_blocked: boolean;
  stop_cents: number;
  resume_cents: number;
  fees_accrued_cents: number;
  fees_paid_cents: number;
  gifts_cents: number;
  order_credit_cents: number;
  credit_total_cents: number;
  remaining_due_cents: number;
  credit_left_cents: number;
};

export async function courierFeeState(): Promise<CourierFeeState | null> {
  const { data, error } = await supabase.rpc('courier_fee_state');
  if (error) return null;
  return (data ?? null) as CourierFeeState | null;
}

/** صف في شاشة التحصيل عند الأوبس. */
export type OpsCourierFee = {
  profile_id: string;
  name: string | null;
  phone: string | null;
  is_test: boolean;
  due_cents: number;
  accrued_cents: number;
  paid_cents: number;
  gifts_cents: number;
  blocked: boolean;
  blocked_at: string | null;
};

export async function opsCourierFees(): Promise<OpsCourierFee[]> {
  const { data, error } = await supabase.rpc('ops_courier_fees');
  if (error) throw new Error(error.message);
  return (data ?? []) as OpsCourierFee[];
}

/** تحصيل كاش من المندوب. السيرفر بيرفض أي مبلغ أكبر من المستحق. */
export async function opsRecordCourierFeePayment(
  profileId: string,
  amountCents: number,
  note: string,
): Promise<void> {
  const { error } = await supabase.rpc('ops_record_courier_fee_payment', {
    p_courier_id: profileId,
    p_amount_cents: amountCents,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}
