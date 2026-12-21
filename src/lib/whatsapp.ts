import { env } from './env';

/**
 * The business number every confirmation message goes to.
 *
 * It is his own number (01501600192) and it is the single place it is written
 * down. Until he has repointed it at the app in Meta's dashboard, the app is
 * pointed at Meta's free test number instead; switching is a one-line change
 * here and nothing else.
 */
/**
 * رقم البيزنس (01501600192) رجع شغال على تطبيق WhatsApp Business عادي على
 * تليفون صاحبه — قرار عبدالله ٢١ ديسمبر ٠٦:٤١. فهو رقم التواصل الرسمي، وكل
 * حاجة بتقول للناس «كلّمنا» بتروح عليه. الرقم القديم (01110663570) بيتشال من
 * أي واجهة للعميل.
 */
export const BUSINESS_WHATSAPP_REACHABLE = true;
export const BUSINESS_NUMBER = '01501600192';
/** الرقم اللي بنقوله للناس يتواصلوا عليه دلوقتي. */
export const SUPPORT_NUMBER = BUSINESS_WHATSAPP_REACHABLE ? BUSINESS_NUMBER : '01110663570';

/** نفس الرقم بالشكل اللي واتساب بيحتاجه: كود البلد ومن غير الصفر. */
export const SUPPORT_NUMBER_INTL = `20${SUPPORT_NUMBER.replace(/^0/, '')}`;

/** لينك واتساب حقيقي بالرقم اللي شغال، بدل نص الناس تنسخه بنفسها. */
export function supportWhatsappLink(text?: string): string {
  const base = `https://wa.me/${SUPPORT_NUMBER_INTL}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/** The same number as WhatsApp needs it: country code, no plus, no leading zero. */
export const BUSINESS_NUMBER_INTL = `20${BUSINESS_NUMBER.replace(/^0/, '')}`;

/**
 * Where the confirmation code is sent. Meta's test number for now, because it is
 * the only number the webhook is attached to. Point this back at
 * BUSINESS_NUMBER_INTL once his own number is live on the app.
 */
export const CONFIRM_NUMBER_INTL = '15556326131';

/** The webhook that receives the message the person sends. */
export const WHATSAPP_WEBHOOK_URL = `${env.supabaseUrl}/functions/v1/whatsapp-verify`;

/**
 * A wa.me link with the code already typed into the message, so the person only
 * has to press send. The code is what proves the number, not the sender.
 */
export function whatsappConfirmLink(code: string): string {
  return `https://wa.me/${CONFIRM_NUMBER_INTL}?text=${encodeURIComponent(code)}`;
}
