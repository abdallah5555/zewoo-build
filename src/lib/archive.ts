import { supabase } from './supabase';

/** صف واحد من أرشيف الشركة — زي ما البوت بيسجّله. */
export type ArchiveFile = {
  id: string;
  created_at: string;
  arrived_at: string | null;
  title: string | null;
  project: string | null;
  kind: string | null;
  summary: string | null;
  tags: string[] | null;
  original_name: string | null;
  mime_type: string | null;
  byte_size: number | null;
  storage_path: string | null;
  sender: string | null;
  filed_by: string | null;
};

export type ArchiveQuery = {
  search?: string;
  /** أنواع الداتا الخام — الفلتر بيفلتر على القيمة اللي في القاعدة، والعرض بس مترجم. */
  kinds?: string[] | null;
  since?: string | null;
  limit?: number;
};

/**
 * القراية بس. RLS على `archive_files` مسموح لـ`my_role() = 'ops'` وحده،
 * فأي دور تاني بيرجع صفر صفوف — والفلترة هنا بتضيّق، مش بتفتح.
 */
export async function listArchiveFiles(query: ArchiveQuery = {}): Promise<ArchiveFile[]> {
  let request = supabase
    .from('archive_files')
    .select('id, created_at, arrived_at, title, project, kind, summary, tags, original_name, mime_type, byte_size, storage_path, sender, filed_by')
    .order('arrived_at', { ascending: false, nullsFirst: false })
    .limit(query.limit ?? 200);

  const search = (query.search ?? '').trim();
  if (search) {
    // البحث بالاسم أو العنوان أو الملخص أو الوسم — كلهم نص حر.
    request = request.or(
      `title.ilike.%${search}%,original_name.ilike.%${search}%,summary.ilike.%${search}%,project.ilike.%${search}%`,
    );
  }
  if (query.kinds && query.kinds.length > 0) {
    request = query.kinds.length === 1 ? request.eq('kind', query.kinds[0]) : request.in('kind', query.kinds);
  }
  if (query.since) request = request.gte('arrived_at', query.since);

  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return (data ?? []) as ArchiveFile[];
}

/** أنواع الملفات اللي في الأرشيف فعلاً، عشان الفلتر ما يعرضش أنواع فاضية. */
export async function archiveKinds(): Promise<string[]> {
  const { data, error } = await supabase.from('archive_files').select('kind').limit(1000);
  if (error) return [];
  const kinds = new Set<string>();
  for (const row of (data ?? []) as { kind: string | null }[]) if (row.kind) kinds.add(row.kind);
  return [...kinds].sort();
}

/**
 * لينك موقّع مؤقت (دقيقة). مش لينك عام: بيتولد لكل دوسة وبيقع لوحده.
 * لو الـstorage مالوش policy للـops، الخطأ بيطلع للمستخدم بنصّه بدل ما يبان مكسور.
 */
export async function archiveDownloadUrl(storagePath: string): Promise<string> {
  const { data, error } = await supabase.storage.from('company-archive').createSignedUrl(storagePath, 60);
  if (error) throw new Error(error.message);
  if (!data?.signedUrl) throw new Error('اللينك ما اتولدش');
  return data.signedUrl;
}
