import { supabase } from './supabase';

export type PublicZone = { name: string; opens_at: string; closes_at: string };

/** المساحة والمواعيد للزائر قبل الدخول. كلها من الجدول، مفيش نص ثابت في الكود. */
export async function publicZone(): Promise<PublicZone | null> {
  const { data, error } = await supabase.rpc('public_zone');
  if (error) return null;
  const raw = data as PublicZone | null;
  return raw && raw.name ? raw : null;
}

/** Above this a zone has no cash cap. A number because the column is not nullable. */
export const NO_CASH_LIMIT_CENTS = 100000000;

/** "10:00" → "١٠ الصبح"، "00:00" → "١٢ بالليل". */
export function arabicHour(hhmm: string): string {
  const hour = Number(String(hhmm).split(':')[0]);
  if (Number.isNaN(hour)) return hhmm;
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  const part = hour >= 12 || hour === 0 ? 'بالليل' : 'الصبح';
  return `${shown} ${part}`;
}

export function hoursLine(opens: string, closes: string): string {
  return `بنشتغل من ${arabicHour(opens)} لـ ${arabicHour(closes)}`;
}
