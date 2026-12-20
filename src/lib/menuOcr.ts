// قراءة نص المنيو اللي بيطلع من OCR → صفوف (اسم + سعر) للشاشة السريعة.
//
// ليه الجزء ده لوحده: الكاميرا و ML Kit محتاجين بناء native، لكن التحويل من نص
// لصفوف منطق عادي بيتفحص هنا من غير تليفون ولا كاميرا. الدقة المقاسة على
// المنيوهات المصرية في docs/menu-ocr.md، والشاشة بتوري للمحل الصفوف دي
// عشان يعدّلها قبل الحفظ — مفيش حفظ تلقائي.

export type MenuRow = { name: string; price: string };

/** الأرقام العربية والهندية → أرقام عادية. */
export function toAsciiDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

const PRICE_WORDS = /(جنيه|ج\.م|ج م|egp|le)/gi;

/**
 * سعر معقول لصنف واحد: من ١ لـ ٩٩٩ جنيه. السقف ده مقصود: الأرقام الأربعة في
 * المنيوهات بتطلع سنين وأرقام صفحات وتليفونات، والصنف اللي فوق ٩٩٩ بيتكتب
 * بإيده. الشاشة بتوري كل صف قبل الحفظ، فالتقصير هنا أرحم من رقم غلط.
 */
function plausible(price: number): boolean {
  return Number.isFinite(price) && price >= 1 && price <= 999;
}

/** آخر رقم في السطر هو السعر — أول رقم ممكن يبقى «٢ قطعة» أو ترقيم. */
function priceFromLine(line: string): { price: string; rest: string } | null {
  const cleaned = toAsciiDigits(line).replace(PRICE_WORDS, ' ');
  const matches = [...cleaned.matchAll(/\d+(?:[.,](\d{1,2}))?/g)];
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1];
  const value = Number(last[0].replace(',', '.'));
  if (!plausible(value)) return null;
  const rest = (cleaned.slice(0, last.index) + ' ' + cleaned.slice((last.index ?? 0) + last[0].length))
    .replace(/[-–—:.·•|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { price: String(Math.round(value * 100) / 100), rest };
}

/** اسم صالح: فيه حروف، مش عنوان قسم، مش رقم لوحده. */
function cleanName(raw: string): string | null {
  const name = raw.replace(/^[\s\d\-–—:.·•|)\]]+/, '').replace(/\s+/g, ' ').trim();
  if (name.length < 2) return null;
  if (!/[\u0621-\u064Aa-zA-Z]/.test(name)) return null;
  return name;
}

/**
 * بيحوّل نص OCR لصفوف. القواعد:
 * - سطر فيه اسم وسعر مع بعض → صف.
 * - سطر اسمه لوحده وسطر اللي بعده رقم لوحده → صف (شائع في المنيوهات).
 * - سطر من غير سعر بيتشال — الشاشة بتحتاج سعر عشان تحفظ.
 * - الاسم المكرر بيتشال (أول واحد بيفضل).
 */
export function parseMenuText(text: string): MenuRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const rows: MenuRow[] = [];
  const seen = new Set<string>();

  const push = (name: string | null, price: string | null) => {
    if (!name || !price) return;
    const key = name.replace(/\s+/g, '');
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({ name, price });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const found = priceFromLine(line);
    if (found) {
      const name = cleanName(found.rest);
      if (name) {
        push(name, found.price);
        continue;
      }
      // السطر كله رقم: يبقى ممكن يكون سعر السطر اللي قبله.
      continue;
    }
    // مفيش رقم في السطر: لو اللي بعده رقم لوحده، يبقى ده اسم + سعر.
    const next = lines[i + 1];
    if (next) {
      const nextCleaned = toAsciiDigits(next).replace(PRICE_WORDS, '');
      const nextDigits = nextCleaned.replace(/[^\d.,]/g, '');
      // لازم السطر اللي بعده يبقى رقم لوحده: لو فيه أي حرف تاني يبقى ده صنف
      // تاني مش سعر للسطر اللي قبله.
      const onlyNumber = nextDigits.length > 0 && nextCleaned.replace(/[\d.,\s\-–—:•·|]+/g, '').length === 0;
      const nextValue = Number(nextDigits.replace(',', '.'));
      if (onlyNumber && plausible(nextValue) && /[\u0621-\u064Aa-zA-Z]/.test(line)) {
        push(cleanName(line), String(Math.round(nextValue * 100) / 100));
        i += 1;
      }
    }
  }

  return rows;
}
