import { currentLang } from './format';
import { isDroppedConnection } from './messages';
import { SUPPORT_NUMBER } from './whatsapp';

/** Turns Supabase auth errors into something a person can read. */
function say(en: string, ar: string): string {
  return currentLang() === 'ar' ? ar : en;
}

const AUTH_CODES: Record<string, string> = {
  PHONE_TAKEN: 'الرقم ده مسجل بالفعل على حساب. سجّل الدخول بدل ما تعمل حساب جديد.',
  PHONE_INVALID: 'اكتب رقم موبايل صحيح.',
  NO_ACCOUNT: 'مفيش حساب بالرقم ده. اعمل حساب الأول.',
};

export function readableAuthError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const message = raw.toLowerCase();
  // فشل الشبكة مش بيوصل في message لوحده: سوبابيز بيرجّع كائن فاضي الرسالة
  // وحاطط السبب في details، فكان النت المقطوع بيتقال عنه «حصلت مشكلة».
  const carried =
    error && typeof error === 'object'
      ? ['name', 'message', 'details', 'hint', 'code']
          .map((key) => (error as Record<string, unknown>)[key])
          .filter((value): value is string => typeof value === 'string' && value.length > 0)
          .join(' ')
      : '';
  const probe = `${raw} ${carried}`.toLowerCase();

  // النت قطع أو السيرفر ما ردّش: نفس جملة باقي التطبيق، بدل «حصلت مشكلة» اللي
  // ما بتقولش للشخص إذا حسابه اتعمل ولا لأ.
  if (
    isDroppedConnection(raw) ||
    isDroppedConnection(carried) ||
    /failed to fetch|networkerror|network error|fetch failed|load failed/.test(probe) ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return say(
      'No connection. What you did has not been sent yet. Try again.',
      'النت قطع، واللي عملته لسه ما وصلش. جرّب تاني، ومفيش حاجة اتكررت.',
    );
  }

  // الدخول الفاشل ما بيقولش إذا الرقم ده كان مسجل ولا لأ: اللي اتحذف حسابه
  // ليه طريق يوصله من غير ما السؤال ده يبقى أداة يتجسس بيها على الناس.
  if (message.includes('invalid login credentials')) {
    return say(
      `That number is not registered, or the password is wrong. If you had an account and deleted it, contact us on ${SUPPORT_NUMBER}.`,
      `الرقم ده مش مسجل عندنا أو كلمة المرور غلط. لو انت كنت مسجل قبل كده ومسحت حسابك، كلّمنا على ${SUPPORT_NUMBER}.`,
    );
  }
  if (message.includes('email not confirmed')) return say('This email is not confirmed yet.', 'الإيميل ده لسه ما اتأكدش. افتح اللينك اللي بعتناه.');
  if (message.includes('user already registered')) return say('This email already has an account. Sign in instead.', 'الإيميل ده عليه حساب بالفعل. سجّل الدخول بدل ما تعمل حساب جديد.');
  if (message.includes('password should be at least')) return say('The password is too short (6 characters minimum).', 'كلمة المرور قصيرة. ٦ حروف على الأقل.');
  if (message.includes('unable to validate email')) return say('That email address does not look right.', 'الإيميل ده مش شكله صح.');
  // مفاتيح الأكواد بحروف كبيرة والرسالة متطبّعة بحروف صغيرة، فالمقارنة
  // كانت بتفشل دايمًا والتطبيق يقع على «حصلت مشكلة» بدل السبب الحقيقي.
  const code = Object.keys(AUTH_CODES).find((key) => message.includes(key.toLowerCase()));
  if (code) return AUTH_CODES[code];
  if (message.includes('Invalid login credentials')) return 'الرقم أو كلمة المرور غلط.';
  if (message.includes('rate limit') || message.includes('too many')) return say('Too many attempts. Wait a minute and try again.', 'حاولت كتير. استنى دقيقة وجرّب تاني.');
  if (message.includes('phone_not_registered')) return 'الرقم ده مش مسجل عندنا.';
  if (message.includes('reset_already_requested')) return 'طلبت استرجاع كلمة السر كذا مرة النهاردة. استنى شوية أو كلمنا على واتساب.';
  if (message.includes('profile_exists')) return say('This account already has a profile.', 'الحساب ده عنده ملف بالفعل.');
  if (message.includes('role_not_allowed')) return say('That role cannot be chosen here.', 'الصلاحية دي مش ممكن تختارها من هنا.');
  if (message.includes('network request failed') || message.includes('failed to fetch')) return say('No connection to the server. Check the network and try again.', 'مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.');

  const hasArabic = /[\u0600-\u06FF]/.test(raw);
  if (raw && (hasArabic || currentLang() !== 'ar')) return raw;
  return say('Something went wrong. Try again.', 'حصلت مشكلة. جرّب تاني.');
}
