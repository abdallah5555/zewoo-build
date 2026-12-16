import { supabase } from './supabase';

export type MyCourierApplication = {
  status: 'none' | 'draft' | 'pending' | 'approved' | 'rejected';
  id: string | null;
  vehicle_type: string | null;
  area: string | null;
  note: string | null;
  submitted_at: string | null;
  decided_at: string | null;
  role: string;
  is_courier: boolean;
  number_confirmed: boolean;
  required: string[];
  missing: string[];
  // بيانات المندوب المكتوبة، بترجع لنفسه بس (الجدول محجوب عن أي حد تاني).
  identity?: Record<string, string | null>;
};

/** Where this account stands with the courier application, if it ever made one. */
export async function myCourierApplication(): Promise<MyCourierApplication> {
  const { data, error } = await supabase.rpc('my_courier_application');
  if (error) throw error;
  const raw = (data ?? {}) as Partial<MyCourierApplication>;
  return {
    status: (raw.status ?? 'none') as MyCourierApplication['status'],
    id: raw.id ?? null,
    vehicle_type: raw.vehicle_type ?? null,
    area: raw.area ?? null,
    note: raw.note ?? null,
    submitted_at: raw.submitted_at ?? null,
    decided_at: raw.decided_at ?? null,
    role: raw.role ?? 'customer',
    is_courier: raw.is_courier === true,
    number_confirmed: raw.number_confirmed === true,
    required: raw.required ?? [],
    missing: raw.missing ?? [],
  };
}

/** First step: vehicle and area, which opens the courier row behind the application. */
export async function startCourierApplication(vehicle: string, area: string): Promise<string> {
  const { data, error } = await supabase.rpc('start_my_courier_application', {
    p_vehicle: vehicle,
    p_area: area.trim() || null,
  });
  if (error) throw error;
  return String(data);
}

/** Last step: the documents are in and the number is confirmed, so it goes to the queue. */
export async function submitCourierApplication(): Promise<{
  ok: boolean;
  reason?: string;
  missing?: string[];
}> {
  const { data, error } = await supabase.rpc('submit_my_courier_application');
  if (error) throw error;
  return (data ?? { ok: false }) as { ok: boolean; reason?: string; missing?: string[] };
}
