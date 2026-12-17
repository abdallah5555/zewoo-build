import * as Location from 'expo-location';

import { setCourierLocation } from './courier';
import { supabase } from './supabase';

export type LocationRole = 'customer' | 'shop' | 'courier';

/** سبب الإذن بلغة الشخص نفسه، مش بلغة النظام. */
export const LOCATION_REASON: Record<LocationRole, string> = {
  customer: 'عشان نحدد عنوان التوصيل بالظبط ونحسب المسافة والأجرة، وعشان تشوف المندوب وهو جاي.',
  shop: 'عشان نحدد مكان المحل على الخريطة، والمندوب يلاقيه من غير مكالمات.',
  courier: 'عشان المحل والعميل يشوفوك على الخريطة وانت شغال، ونجيب لك أقرب الطلبات ليك.',
};

export type LocationAnswer = 'granted' | 'denied' | 'blocked';

/** بيطلب الإذن ويقول النتيجة بصراحة: اتسمح، اترفض، أو مرفوض من إعدادات الجهاز. */
export async function askLocation(role: LocationRole): Promise<LocationAnswer> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return 'granted';
  if (!current.canAskAgain) return 'blocked';
  const asked = await Location.requestForegroundPermissionsAsync();
  if (asked.granted) return 'granted';
  return asked.canAskAgain ? 'denied' : 'blocked';
}

export async function currentFix(): Promise<{ lat: number; lng: number } | null> {
  try {
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: position.coords.latitude, lng: position.coords.longitude };
  } catch {
    return null;
  }
}

/**
 * متابعة موقع المندوب وهو شغال: كل ٣٠ ثانية أو كل ٥٠ متر، بدقة متوازنة عشان البطارية.
 * بترجع دالة بتوقف المتابعة — لازم تتنادى أول ما يقفل «شغال».
 */
export type TrackingState = 'granted' | 'denied' | 'blocked' | 'failed';

export function startCourierTracking(
  onSent?: (at: Date) => void,
  onState?: (state: TrackingState) => void,
): () => void {
  let stopped = false;
  let subscription: Location.LocationSubscription | null = null;

  (async () => {
    const answer = await askLocation('courier');
    // الحالة بترجع للشاشة دايمًا، مش بتتبلع في السكوت: لو الإذن مرفوض،
    // المندوب لازم يشوف ليه ويدوس يسمح تاني.
    onState?.(answer === 'granted' ? 'granted' : answer);
    if (answer !== 'granted' || stopped) return;
    // قراية واحدة فورًا، وبعدها المتابعة كل ٣٠ ثانية: مندوب كان شغال من
    // امبارح مكانه كان بيفضل قديم لحد أول حركة.
    const first = await currentFix();
    if (first && !stopped) {
      await setCourierLocation(first.lat, first.lng)
        .then(() => onSent?.(new Date()))
        .catch(() => onState?.('failed'));
    }
    if (stopped) return;
    subscription = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 30000,
        distanceInterval: 50,
      },
      (position) => {
        if (stopped) return;
        setCourierLocation(position.coords.latitude, position.coords.longitude)
          .then(() => onSent?.(new Date()))
          .catch((error) => {
            // مبنخبيش الفشل: لو الكتابة بترجع، لازم يبان في اللوج بدل ما يبقى لغز.
            console.warn('[location] courier position not saved:', (error as Error)?.message ?? error);
          });
      },
    );
  })();

  return () => {
    stopped = true;
    subscription?.remove();
    subscription = null;
  };
}

/**
 * زرار «اسمح بالموقع»: بيسأل تاني، ولو الإذن جه بيبعت قراية واحدة فورًا.
 * بيرجّع الحالة عشان الشاشة تقول للمندوب إيه اللي حصل.
 */
export async function sendCourierFixNow(): Promise<TrackingState> {
  const answer = await askLocation('courier');
  if (answer !== 'granted') return answer;
  const fix = await currentFix();
  if (!fix) return 'failed';
  try {
    await setCourierLocation(fix.lat, fix.lng);
    return 'granted';
  } catch {
    return 'failed';
  }
}

/** «دلوقتي» / «من ٣ دقايق» / «من ساعتين» / «مش معروف» — عشان محدش يفتكر الموقع لحظي وهو قديم. */
export function sinceLabel(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return 'مش معروف';
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return 'مش معروف';
  const minutes = Math.max(0, Math.round((now.getTime() - at) / 60000));
  // «بقاله ساعة» هي اللي حد بيقولها، مش «من 1 ساعة». والأرقام عربية عشان
  // الجملة كلها عربية، مش رقم لاتيني في نص عربي.
  const ar = (n: number) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
  if (minutes <= 1) return 'دلوقتي';
  if (minutes < 60) return `بقاله ${ar(minutes)} دقيقة`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `بقاله ${ar(hours)} ${hours === 1 ? 'ساعة' : hours === 2 ? 'ساعتين' : 'ساعات'}`;
  const days = Math.round(hours / 24);
  return `بقاله ${ar(days)} ${days === 1 ? 'يوم' : days === 2 ? 'يومين' : 'أيام'}`;
}

/** موقع المندوب على أوردر معيّن، للعميل. السيرفر بيسمح بالقراءة وانت في الطريق بس. */
export type CourierPosition = { lat: number; lng: number; seen_at: string };

export async function orderCourierPosition(courierId: string): Promise<CourierPosition | null> {
  const { data, error } = await supabase
    .from('courier_locations')
    .select('lat, lng, seen_at')
    .eq('courier_id', courierId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as { lat?: number; lng?: number; seen_at?: string };
  if (row.lat == null || row.lng == null) return null;
  return { lat: row.lat, lng: row.lng, seen_at: row.seen_at ?? new Date().toISOString() };
}
