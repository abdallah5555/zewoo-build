/**
 * البحث عن مكان على الخريطة: تحويل نص ملزوق (إحداثيات أو لينك خرائط) لنقطة،
 * وبحث بالاسم على Nominatim (OpenStreetMap) من غير مفتاح.
 *
 * قواعد Nominatim: طلب واحد في الثانية على الأكثر، وUser-Agent بيعرّف التطبيق.
 * الاتنين متطبقين هنا: الطلبات بتتصفّ (طلب واحد كل ١.١ ثانية) والـUser-Agent
 * ثابت. على الويب المتصفح بيرمي هيدر User-Agent بنفسه، وده مقبول — السيرفر
 * بياخد Referer.
 */

export type Place = { lat: number; lon: number; label: string };

const USER_AGENT = 'ZewooDelivery/0.4.18 (app; map search)';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';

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

let lastCall = 0;

async function waitForSlot(): Promise<void> {
  const gap = 1100;
  const wait = lastCall + gap - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall = Date.now();
}

/**
 * بحث بالاسم. بيرجّع [] لو مفيش نتايج (ده مش خطأ)، وبيرمي لو الخدمة ما اتوصلتش
 * عشان الشاشة تفرّق بين «مفيش نتايج» و«مفيش نت».
 */
export async function searchPlace(query: string, near?: { lat: number; lon: number }): Promise<Place[]> {
  const q = normalizeDigits(query ?? '').trim();
  if (q.length < 2) return [];
  await waitForSlot();
  let url = `${NOMINATIM}?format=jsonv2&limit=5&accept-language=ar&q=${encodeURIComponent(q)}`;
  if (near && inRange(near.lat, near.lon)) {
    // viewbox بيقرّب النتايج من مكان الخريطة الحالي من غير ما يمنع نتايج بعيدة.
    const d = 0.6;
    const box = [near.lon - d, near.lat + d, near.lon + d, near.lat - d].join(',');
    url += `&viewbox=${encodeURIComponent(box)}`;
  }
  // مهلة ٩ ثواني من غير AbortController: الـsignal مش موجود في كل نسخ RN،
  // والمهلة بالـrace بتشتغل في كل مكان.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('search timeout')), 9000);
      }),
    ]);
    if (!res.ok) throw new Error(`nominatim ${res.status}`);
    const rows = (await res.json()) as { lat?: string; lon?: string; display_name?: string; name?: string }[];
    return rows
      .map((row) => ({
        lat: Number(row.lat),
        lon: Number(row.lon),
        label: row.display_name || row.name || '',
      }))
      .filter((place) => inRange(place.lat, place.lon));
  } finally {
    if (timer) clearTimeout(timer);
  }
}
