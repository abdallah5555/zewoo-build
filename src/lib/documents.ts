import { supabase } from './supabase';

/**
 * رابط موقّع لصورة مستند في الbucket الخاص. الbucket مش عام، فالصورة بتتقرا
 * برابط مؤقت بيتولد كل مرة — مش بنخزنه، عشان ما ينتهيش تحت إيد المراجع.
 */
export async function documentSignedUrl(path: string | null | undefined): Promise<string | null> {
  const clean = (path ?? '').trim();
  if (!clean || clean === 'declined') return null;
  const { data, error } = await supabase.storage.from('documents').createSignedUrl(clean, 600);
  if (error) return null;
  return data?.signedUrl ?? null;
}

/**
 * الملفات اللي ليها صف في الداتابيز ومفيش لها كائن في الـbucket.
 *
 * حصل فعلاً: صفوف documents مكتوبة وحالتها pending، والصور عمرها ما وصلت
 * التخزين، فالمراجع بيشوف صورة مكسورة وزرار «وافق» جنبها. المراجع مش المفروض
 * يقبل مستند مش شايفه، فبنقوله الملف مش موجود بدل ما نسيبه يقرر على الفراغ.
 */
export async function missingDocuments(paths: (string | null | undefined)[]): Promise<Set<string>> {
  const wanted = paths.map((p) => (p ?? '').trim()).filter((p) => p && p !== 'declined');
  const missing = new Set<string>();
  if (wanted.length === 0) return missing;
  // بنسأل نفس السؤال اللي المتصفح بيسأله: بنجيب رابط موقّع ونجرّبه. قائمة
  // المجلد مش مضمونة لكل دور، والرابط هو اللي بيحدد إذا كانت الصورة هتظهر
  // للمراجع ولا لأ.
  await Promise.all(
    wanted.map(async (path) => {
      const signed = await documentSignedUrl(path);
      if (!signed) {
        missing.add(path);
        return;
      }
      try {
        const head = await fetch(signed, { method: 'HEAD' });
        if (!head.ok) missing.add(path);
      } catch {
        missing.add(path);
      }
    }),
  );
  return missing;
}
