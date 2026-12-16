import { supabase } from './supabase';

export type RecoveryResult = { ok: boolean; error?: string; left?: number };

/** The code he picked. Stored hashed on the server, never shown again. */
export async function setMyRecoveryCode(code: string): Promise<void> {
  const { error } = await supabase.rpc('set_my_recovery_code', { p_code: code });
  if (error) throw new Error(error.message);
}

export async function myRecoveryState(): Promise<{ has_code: boolean; set_at: string | null } | null> {
  const { data, error } = await supabase.rpc('my_recovery_state');
  if (error) throw new Error(error.message);
  return data as { has_code: boolean; set_at: string | null } | null;
}

/**
 * Number plus the code he chose, then a new password.
 * The server answers with what to say: wrong code and how many tries are left,
 * or that the path is locked and a human is taking over.
 */
export async function resetPasswordWithCode(
  phone: string,
  code: string,
  newPassword: string,
): Promise<RecoveryResult> {
  const { data, error } = await supabase.rpc('reset_password_with_code', {
    p_phone: phone,
    p_code: code,
    p_new_password: newPassword,
  });
  if (error) return { ok: false, error: error.message };
  return (data ?? { ok: false, error: 'UNKNOWN' }) as RecoveryResult;
}

/** Step one of the reset: is the number + code right? Nothing is changed. Same five-try lock. */
export async function checkRecoveryCode(phone: string, code: string): Promise<RecoveryResult> {
  const { data, error } = await supabase.rpc('check_recovery_code', { p_phone: phone, p_code: code });
  if (error) return { ok: false, error: error.message };
  return (data ?? { ok: false, error: 'UNKNOWN' }) as RecoveryResult;
}
