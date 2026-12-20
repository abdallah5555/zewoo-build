/**
 * صف العروض في الرئيسية: مفيش كارتين بنفس الصورة جنب بعض.
 *
 * ليه: الصور التجريبية قليلة، فثلاث كروت طلعوا بنفس صورة الساندوتش — العميل
 * بيقراها عيب في التطبيق مش تكرار في المصدر. لو الصور مش كفاية، الصف بيقصّر
 * (كارتين) بدل ما يكرر نفس الصورة. الكارت اللي من غير صورة بيفضل: مكانه فيه
 * اسم الصنف، وده مش تكرار.
 */
export type PhotoRow = { id: string; image_url?: string | null };

export function distinctByPhoto<T extends PhotoRow>(rows: T[], limit = 6): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const photo = (row.image_url ?? '').trim();
    if (photo) {
      if (seen.has(photo)) continue;
      seen.add(photo);
    }
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}
