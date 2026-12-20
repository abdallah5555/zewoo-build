/** Every phone number is stored and compared in one shape: +20XXXXXXXXXX. */
export function normalizePhone(input: string): string | null {
  // أرقام عربية/فارسية بتتحوّل الأول: من غير كده اللي بيكتب ٠١١… على كيبورد
  // عربي كان بياخد «اكتب رقم موبايل صح» ورقمه صح.
  const digits = input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^0-9]/g, '');
  if (!digits) return null;

  let d = digits;
  if (d.startsWith('0020')) d = d.slice(2);
  else if (d.startsWith('20')) d = d;
  else if (d.startsWith('0')) d = `20${d.slice(1)}`;
  else if (d.length === 10 && d.startsWith('1')) d = `20${d}`;

  // الرقم المصري المحمول شكله واحد بالظبط: 20 + 1[0125] + 8 أرقام = 12 رقم.
  // قبل كده كان الشرط الوحيد إن الطول >= 10، فدخلت أرقام بـ12 و13 رقم
  // (زي 015000009912) واتخزنت بزيادة صفر، وبقت أرقام مش موجودة.
  if (!/^20(10|11|12|15)\d{8}$/.test(d)) return null;
  return `+${d}`;
}

/**
 * The account is still an e-mail account inside Supabase, so every phone gets a
 * fixed internal address. The same phone always maps to the same account.
 */
export function phoneLoginEmail(phone: string): string | null {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  return `p${normalized.replace('+', '')}@phone.delivery.app`;
}

/**
 * بعض الحسابات القديمة اتزرعت بالإيميل الداخلي بشكله القديم (p0XXXXXXXXXX)،
 * فالدخول بالرقم بيدوّر على p20XXXXXXXXXX وما بيلاقيهاش. دي نفس الرقم بالشكل
 * القديم، وبنستخدمها بس كتجربة تانية لما الأولى ترفض.
 */
export function legacyPhoneEmail(phone: string): string | null {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  const digits = normalized.replace('+', '');
  const local = digits.startsWith('20') ? `0${digits.slice(2)}` : digits;
  return `p${local}@phone.delivery.app`;
}

/** +201110663570 → 0111 066 3570 */
export function prettyPhone(phone: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/[^0-9]/g, '');
  const local = digits.startsWith('20') ? `0${digits.slice(2)}` : digits;
  if (local.length !== 11) return phone;
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
}

export function looksLikePhone(input: string): boolean {
  return !input.includes('@') && input.replace(/[^0-9]/g, '').length >= 8;
}

/** The internal address never reaches the screen: a phone account shows its number. */
export function displayAccount(email: string | null | undefined): string {
  if (!email) return '';
  const match = /^p(\d+)@phone\.delivery\.app$/.exec(email);
  if (match) return prettyPhone(`+${match[1]}`);
  return email;
}
