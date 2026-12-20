import { supabase } from './supabase';

/** الأرقام اللي بتمنع الحذف أو لازم الشخص يشوفها قبل ما يطلب. */
export type AccountBlockers = {
  live_orders: number;
  shop_live_orders: number;
  open_cash_cents: number;
  documents_in_review: number;
};

export type DeletionRequest = {
  id: string;
  status: string;
  created_at: string;
  acknowledged: boolean;
  blockers: AccountBlockers;
} | null;

export type DeletionResult = {
  ok: boolean;
  needs_confirmation?: boolean;
  already?: boolean;
  request_id?: string;
  blockers: AccountBlockers;
};

export type OpsDeletion = {
  id: string;
  profile_id: string;
  role: string;
  name: string | null;
  phone: string | null;
  note: string | null;
  acknowledged: boolean;
  created_at: string;
  blockers: AccountBlockers;
};

export async function myAccountBlockers(): Promise<AccountBlockers> {
  const { data, error } = await supabase.rpc('my_account_blockers');
  if (error) throw new Error(error.message);
  return data as AccountBlockers;
}

export async function requestAccountDeletion(note: string | null, acknowledged: boolean): Promise<DeletionResult> {
  const { data, error } = await supabase.rpc('request_account_deletion', {
    p_note: note,
    p_acknowledged: acknowledged,
  });
  if (error) throw new Error(error.message);
  return data as DeletionResult;
}

export async function myDeletionRequest(): Promise<DeletionRequest> {
  const { data, error } = await supabase.rpc('my_deletion_request');
  if (error) throw new Error(error.message);
  return (data ?? null) as DeletionRequest;
}

export async function withdrawAccountDeletion(): Promise<void> {
  const { error } = await supabase.rpc('withdraw_account_deletion');
  if (error) throw new Error(error.message);
}

export async function opsDeletionQueue(): Promise<OpsDeletion[]> {
  const { data, error } = await supabase.rpc('ops_deletion_queue');
  if (error) throw new Error(error.message);
  return (data ?? []) as OpsDeletion[];
}

export async function opsCompleteAccountDeletion(id: string, note: string | null): Promise<void> {
  const { error } = await supabase.rpc('ops_complete_account_deletion', {
    p_request_id: id,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}

/** مسارات المستندات في التخزين، علشان التطبيق يشيل الملفات عن طريق Storage API. */
export async function opsDeletionStoragePaths(id: string): Promise<string[]> {
  const { data, error } = await supabase.rpc('ops_deletion_storage_paths', { p_request_id: id });
  if (error) throw new Error(error.message);
  return (data as string[] | null) ?? [];
}

export function blockersTotal(blockers: AccountBlockers | null | undefined): number {
  if (!blockers) return 0;
  return (
    (blockers.live_orders ?? 0) +
    (blockers.shop_live_orders ?? 0) +
    (blockers.open_cash_cents ?? 0 > 0 ? 1 : 0) +
    (blockers.documents_in_review ?? 0)
  );
}

/** الرقم متأكد من الويب هوك، فالشاشة بتقراه من البروفايل بدل ما تثق بعلم محلي. */
export async function numberConfirmed(): Promise<boolean> {
  const { data } = await supabase.from('profiles').select('number_confirmed').single();
  return Boolean((data as { number_confirmed: boolean } | null)?.number_confirmed);
}

/** اسم ودور صاحب الحساب — بيتبعتوا مع طلب الدعم عشان الفريق يعرف مين بيكلمه. */
export async function myNameAndRole(): Promise<{ name: string | null; role: string | null }> {
  const { data } = await supabase.from('profiles').select('full_name, role').eq('id', (await supabase.auth.getUser()).data.user?.id ?? '').maybeSingle();
  const row = data as { full_name: string | null; role: string | null } | null;
  const name = row?.full_name && String(row.full_name).trim() ? String(row.full_name).trim() : null;
  return { name, role: row?.role ?? null };
}

/** رابط واتساب الدعم من السيرفر — الشاشة بتبني عليه نص الرسالة. */
export async function supportContact(name: string | null, role: string | null): Promise<string | null> {
  const { data, error } = await supabase.rpc('support_contact', { p_name: name, p_role: role });
  if (error) throw error;
  return ((data as { whatsapp?: string } | null)?.whatsapp) ?? null;
}

/** روابط الدعم اللي السيرفر بيرجّعها (واتساب + فيسبوك). */
export async function supportLinks(): Promise<{ whatsapp: string | null; facebook: string | null }> {
  const { data, error } = await supabase.rpc('support_contact', { p_name: null, p_role: null });
  if (error) throw error;
  const row = (data ?? {}) as { whatsapp?: string; facebook?: string };
  return { whatsapp: row.whatsapp ?? null, facebook: row.facebook ?? null };
}
