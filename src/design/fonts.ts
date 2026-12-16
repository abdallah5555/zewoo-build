/**
 * الخط: Cairo، خط عربي اتعمل للشاشات. بيتحممّل مرة واحدة عند فتح التطبيق.
 *
 * لو النسخة اللي على التليفون مش فيها موديول الخطوط (تحديث OTA على APK قديم)،
 * بنكممّل بخط التليفون نفسه من غير ما نكسر حاجة.
 */
import { Platform } from 'react-native';

export const families = {
  regular: 'Cairo_400Regular',
  medium: 'Cairo_500Medium',
  semibold: 'Cairo_600SemiBold',
  bold: 'Cairo_700Bold',
  // ٨٠٠ اتشال: ملفه على الويب كان بيرفض يتفك، وبيسيب التطبيق على شاشة فاضية.
  // ٧٠٠ بيشيل مكانه ومحدش بيخسر حاجة.
  extrabold: 'Cairo_700Bold',
} as const;

let loaded = false;

export function fontsLoaded(): boolean {
  return loaded;
}

/** بيختار ملف الخط حسب الوزن اللي في الستايل. */
export function familyFor(weight?: string | number): string | undefined {
  if (!loaded) return undefined;
  const w = String(weight ?? '400');
  if (w === 'bold' || w === '700') return families.bold;
  if (w === '800' || w === '900') return families.extrabold;
  if (w === '600') return families.semibold;
  if (w === '500') return families.medium;
  return families.regular;
}

/**
 * الخطوط متحطوطة في الريبو نفسه ومطلوبة طلب ثابت (require) مش import ديناميكي.
 * السبب: الـimport الديناميكي للباكدج كان بيخلي ميتغرو مايشوفش ملفات الـttf وقت
 * بناء الويب، فالتطبيق كان بيطلب مسار غير موجود، السيرفر يرجّع صفحة HTML،
 * والخط ما يتفكش والشاشة تفضل على «بنحممّل الخط…» للأبد.
 */
const CAIRO = {
  Cairo_400Regular: require('../../assets/fonts/Cairo_400Regular.ttf'),
  Cairo_500Medium: require('../../assets/fonts/Cairo_500Medium.ttf'),
  Cairo_600SemiBold: require('../../assets/fonts/Cairo_600SemiBold.ttf'),
  Cairo_700Bold: require('../../assets/fonts/Cairo_700Bold.ttf'),
};

export async function loadFonts(): Promise<boolean> {
  try {
    const Font = await import('expo-font');
    await Font.loadAsync(CAIRO);
    loaded = true;
    return true;
  } catch {
    // مفيش موديول خطوط في النسخة دي: خط التليفون، والباقي شغال.
    loaded = false;
    return Platform.OS === 'web';
  }
}
