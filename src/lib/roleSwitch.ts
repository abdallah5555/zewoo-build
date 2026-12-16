import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from './supabase';

/** الحساب الوحيد اللي شايف سويتش الفئات. البوابة الحقيقية في الداتابيز، دي بس للعرض. */
export const ROLE_SWITCH_PROFILE_ID = 'fd7722e3-dba9-46bd-ae41-ea853a97daeb';

export type SwitchableRole = 'customer' | 'shop' | 'courier' | 'ops';

export type SwitchResult = {
  role: SwitchableRole;
  profile_id: string;
  shop_id: string | null;
  courier: boolean;
  made: number;
  dropped: number;
};

const TEST_KEY = 'testmode.role.v1';

export function canSwitchRoles(profileId?: string | null): boolean {
  return profileId === ROLE_SWITCH_PROFILE_ID;
}

export async function switchMyRole(role: SwitchableRole): Promise<SwitchResult> {
  const { data, error } = await supabase.rpc('switch_my_role', { p_role: role });
  if (error) throw error;
  const raw = (data ?? {}) as Partial<SwitchResult>;
  return {
    role: (raw.role ?? role) as SwitchableRole,
    profile_id: String(raw.profile_id ?? ''),
    shop_id: raw.shop_id ?? null,
    courier: raw.courier === true,
    made: Number(raw.made ?? 0),
    dropped: Number(raw.dropped ?? 0),
  };
}

/** وضع التجربة بيتسجّل على الجهاز عشان الشريط يفضل باين في كل شاشة. */
export async function setTestMode(role: SwitchableRole | null): Promise<void> {
  try {
    if (role === null) await AsyncStorage.removeItem(TEST_KEY);
    else await AsyncStorage.setItem(TEST_KEY, role);
  } catch {
    // الشريط مش عرضة للسقوط لو التخزين رفض.
  }
}

export async function readTestMode(): Promise<SwitchableRole | null> {
  try {
    const value = await AsyncStorage.getItem(TEST_KEY);
    return value === 'customer' || value === 'shop' || value === 'courier' || value === 'ops' ? value : null;
  } catch {
    return null;
  }
}

export const ROLE_LABELS: Record<SwitchableRole, { ar: string; en: string }> = {
  customer: { ar: 'عميل', en: 'Customer' },
  shop: { ar: 'محل', en: 'Shop' },
  courier: { ar: 'مندوب', en: 'Courier' },
  ops: { ar: 'إدارة', en: 'Ops' },
};

export function roleHomePath(role: SwitchableRole): string {
  if (role === 'shop') return '/shop';
  if (role === 'courier') return '/courier';
  if (role === 'ops') return '/admin';
  return '/customer';
}
