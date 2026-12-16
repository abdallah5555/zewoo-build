/**
 * البحث عن مكان على الخريطة: تحويل نص ملزوق (إحداثيات أو لينك خرائط) لنقطة،
 * وبحث بالاسم في **قاعدة بياناتنا**.
 *
 * ليه مش خدمة برّه: سياسة OSMF بتمنع إرسال بيانات شخصية، وحد الطلبات مجموع على
 * كل مستخدمي التطبيق (مستحيل يتحقق من الكلاينت)، والـautocomplete ممنوع منعًا
 * باتًا. والأهم: عنوان محل أو بيت خاص مايخرجش من التطبيق. أسماء الشوارع
 * والأماكن في منطقة الإطلاق محمّلة عندنا في `map_places` (تنزيل واحد من OSM،
 * مش وقت التشغيل)، والبحث بيعدي من `search_map_places`.
 */

import { supabase } from './supabase';

export type Place = { lat: number; lon: number; label: string; distanceM?: number | null };

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** أرقام عربية/فارسية وفاصلة عشرية عربية → أرقام لاتينية، عشان اللزق من كيبورد عربي يشتغل. */
export function normalizeDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    const ar = AR_DIGITS.indexOf(ch);
    if (ar >= 0) {
      out += String(ar);
      continue;
    }
    const fa = FA_DIGITS.indexOf(ch);
    if (fa >= 0) {
      out += String(fa);
      continue;
    }
    if (ch === '٫') {
      out += '.';
      continue;
    }
    if (ch === '،') {
      out += ',';
      continue;
    }
    out += ch;
  }
  return out;
}

function inRange(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/** يقبل الترتيبين: lat,lon و lon,lat. */
function pair(a: number, b: number): { lat: number; lon: number } | null {
  if (inRange(a, b)) return { lat: a, lon: b };
  if (inRange(b, a)) return { lat: b, lon: a };
  return null;
}

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';

const PATTERNS = [
  // جوجل مابس: .../@30.2134,31.3521,17z
  new RegExp(`@${NUM},${NUM}`),
  // جوجل مابس: ...!3d30.2134!4d31.3521
  new RegExp(`!3d${NUM}!4d${NUM}`),
  // q=30.21,31.35 / ll= / center= / daddr=
  new RegExp(`[?&#](?:q|query|ll|center|daddr|destination)=${NUM},${NUM}`),
  // لزق مباشر: 30.21, 31.35
  new RegExp(`^${NUM}\\s*[,;]\\s*${NUM}$`),
  // لزق مباشر بمسافة: 30.21 31.35
  new RegExp(`^${NUM}\\s+${NUM}$`),
];

/**
 * النص الملزوق → نقطة، أو null لو مش إحداثيات.
 * بيتعامل مع: «30.21, 31.35»، «30.21 31.35»، أرقام عربية، ولينكات جوجل مابس.
 */
export function parseCoords(raw: string): Place | null {
  const text = normalizeDigits(raw ?? '').trim();
  if (!text) return null;
  for (const pattern of PATTERNS) {
    const hit = text.match(pattern);
    if (!hit) continue;
    const point = pair(Number(hit[1]), Number(hit[2]));
    if (point) return { lat: point.lat, lon: point.lon, label: `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}` };
  }
  return null;
}

/** لينك من غير إحداثيات جواه (زي maps.app.goo.gl المختصر) — الرسالة لازم تقول كده. */
export function looksLikeLink(raw: string): boolean {
  return /^https?:\/\//i.test(normalizeDigits(raw ?? '').trim());
}

/**
 * بحث بالاسم في أماكن منطقة الإطلاق المخزّنة عندنا. بيرجّع [] لو مفيش نتايج
 * (ده مش خطأ)، وبيرمي لو القراية نفسها فشلت عشان الشاشة تفرّق بين «مفيش نتايج»
 * و«البحث مش متاح».
 *
 * مفيش أي شبكة خارجية هنا، ومفيش throttle: البحث محلي في الداتابيز.
 */
export async function searchPlace(query: string, near?: { lat: number; lon: number }): Promise<Place[]> {
  const q = normalizeDigits(query ?? '').trim();
  if (q.length < 2) return [];
  const { data, error } = await supabase.rpc('search_map_places', {
    p_q: q,
    p_lat: near && inRange(near.lat, near.lon) ? near.lat : null,
    p_lon: near && inRange(near.lat, near.lon) ? near.lon : null,
    p_limit: 8,
  });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { name: string; lat: number; lon: number; distance_m: number | null }[];
  return rows
    .map((row) => ({ lat: Number(row.lat), lon: Number(row.lon), label: row.name, distanceM: row.distance_m }))
    .filter((place) => inRange(place.lat, place.lon));
}
