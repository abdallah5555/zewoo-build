import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';

/**
 * الحاجات التلاتة اللي بتوقف تتبع الموقع والمندوب شغال:
 * إذن الموقع «دايمًا»، استثناء البطارية، والتشغيل التلقائي عند الشركات.
 * الأولى بنقراها من النظام. التانية والتالتة مفيش في البيلد دالة تقراها،
 * فبنمشي على تأكيد الشخص نفسه وبنسجّله بتاريخه.
 */

const KEY = 'keepalive.confirmed.v1';

export type Confirmed = { battery: boolean; autostart: boolean; at: string | null };

export async function readConfirmed(): Promise<Confirmed> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return { battery: false, autostart: false, at: null };
    const parsed = JSON.parse(raw) as Partial<Confirmed>;
    return { battery: parsed.battery === true, autostart: parsed.autostart === true, at: parsed.at ?? null };
  } catch {
    return { battery: false, autostart: false, at: null };
  }
}

export async function setConfirmed(kind: 'battery' | 'autostart', value: boolean): Promise<Confirmed> {
  const current = await readConfirmed();
  const next: Confirmed = { ...current, [kind]: value, at: new Date().toISOString() };
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
  return next;
}

export type BackgroundState = 'granted' | 'denied' | 'undetermined';

export async function backgroundState(): Promise<BackgroundState> {
  if (Platform.OS === 'web') return 'denied';
  try {
    const foreground = await Location.getForegroundPermissionsAsync();
    if (!foreground.granted) return 'undetermined';
    const background = await Location.getBackgroundPermissionsAsync();
    if (background.granted) return 'granted';
    return background.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'undetermined';
  }
}

/**
 * الطلب: الأول «وانت بتستخدم التطبيق»، وبعدها «دايمًا».
 * من أندرويد ١١ النظام مش بيعرض «دايمًا» في نفس النافذة، بيفتح صفحة الإعدادات،
 * فبنقرا الحالة تاني بعد ما الشخص يرجع للتطبيق بدل ما نفترض إنها اتسمحت.
 */
export async function askBackground(): Promise<BackgroundState> {
  if (Platform.OS === 'web') return 'denied';
  try {
    const foreground = await Location.getForegroundPermissionsAsync();
    if (!foreground.granted) {
      const asked = await Location.requestForegroundPermissionsAsync();
      if (!asked.granted) return 'denied';
    }
    const background = await Location.getBackgroundPermissionsAsync();
    if (!background.granted) await Location.requestBackgroundPermissionsAsync();
    return await backgroundState();
  } catch {
    return 'denied';
  }
}

/** أقرب صفحة نقدر نفتحها من غير موديول زيادة: صفحة التطبيق نفسه. */
export function openAppSettings(): void {
  Linking.openSettings().catch(() => undefined);
}

export type Vendor = 'xiaomi' | 'huawei' | 'honor' | 'oppo' | 'realme' | 'vivo' | 'samsung' | 'transsion' | 'other';

export function vendor(): Vendor {
  const make = (Device.manufacturer ?? '').toLowerCase();
  const brand = (Device.brand ?? '').toLowerCase();
  const all = `${make} ${brand}`;
  if (/xiaomi|redmi|poco/.test(all)) return 'xiaomi';
  if (/huawei/.test(all)) return 'huawei';
  if (/honor/.test(all)) return 'honor';
  if (/oppo|oneplus/.test(all)) return 'oppo';
  if (/realme/.test(all)) return 'realme';
  if (/vivo|iqoo/.test(all)) return 'vivo';
  if (/samsung/.test(all)) return 'samsung';
  if (/tecno|infinix|itel|transsion/.test(all)) return 'transsion';
  return 'other';
}

export function vendorName(v: Vendor, ar: boolean): string {
  const names: Record<Vendor, [string, string]> = {
    xiaomi: ['شاومي / ريدمي / بوكو', 'Xiaomi / Redmi / POCO'],
    huawei: ['هواوي', 'Huawei'],
    honor: ['هونر', 'Honor'],
    oppo: ['أوبو / ون بلس', 'Oppo / OnePlus'],
    realme: ['ريلمي', 'Realme'],
    vivo: ['فيفو / iQOO', 'Vivo / iQOO'],
    samsung: ['سامسونج', 'Samsung'],
    transsion: ['تكنو / إنفينكس / itel', 'Tecno / Infinix / itel'],
    other: ['موبايلك', 'your phone'],
  };
  return names[v][ar ? 0 : 1];
}

/** خطوات التشغيل التلقائي لكل شركة، بالاسم اللي بيظهر في شاشة الموبايل. */
export function autostartSteps(v: Vendor, ar: boolean): string[] {
  const arSteps: Record<Vendor, string[]> = {
    xiaomi: [
      'افتح «الإعدادات» ← «التطبيقات» ← «إدارة التطبيقات»',
      'دوس على «زيو دليفري» ← «التشغيل التلقائي»',
      'شغّل المفتاح، ومن «توفير البطارية» اختار «بدون قيود»',
    ],
    huawei: [
      'افتح «الإعدادات» ← «البطارية» ← «تشغيل التطبيقات في الخلفية»',
      'اختار «زيو دليفري» ← «إدارة يدوية»',
      'شغّل «التشغيل التلقائي» و«التشغيل في الخلفية» و«التشغيل عند إغلاق الشاشة»',
    ],
    honor: [
      'افتح «الإعدادات» ← «البطارية» ← «تشغيل التطبيقات»',
      'اختار «زيو دليفري» وشغّل «التشغيل التلقائي» و«التشغيل في الخلفية»',
    ],
    oppo: [
      'افتح «الإعدادات» ← «البطارية» ← «تحسين الطاقة»',
      'اختار «زيو دليفري» وخلّيه «اسمح بالتشغيل في الخلفية»',
      'ومن «الإعدادات» ← «التطبيقات» ← «التشغيل التلقائي» شغّل زيو دليفري',
    ],
    realme: [
      'افتح «الإعدادات» ← «البطارية» ← «تحسين الطاقة»',
      'اختار «زيو دليفري» ← «اسمح بالتشغيل في الخلفية»',
      'ومن «إدارة التطبيقات» ← «التشغيل التلقائي» شغّل زيو دليفري',
    ],
    vivo: [
      'افتح «الإعدادات» ← «البطارية» ← «استهلاك الطاقة في الخلفية»',
      'اختار «زيو دليفري» ← «اسمح»',
      'ومن «iManager» ← «إدارة التطبيقات» ← «التشغيل التلقائي» شغّل زيو دليفري',
    ],
    samsung: [
      'افتح «الإعدادات» ← «العناية بالبطارية» ← «حدود استخدام الخلفية»',
      'شيل «زيو دليفري» من «التطبيقات النايمة»',
      'ومن «الإعدادات» ← «التطبيقات» ← «زيو دليفري» ← «البطارية» خلّيها «بدون قيود»',
    ],
    transsion: [
      'افتح «الإعدادات» ← «التطبيقات» ← «زيو دليفري»',
      'اختار «البطارية» ← «بدون قيود» أو «اسمح بالتشغيل في الخلفية»',
      'لو لقيت «Phone Master» أو «Power Marathon» شيل زيو دليفري من التنظيف التلقائي',
    ],
    other: [
      'افتح «الإعدادات» ← «التطبيقات» ← «زيو دليفري»',
      'اختار «البطارية» وحوّلها «بدون قيود»',
      'لو فيه «التشغيل التلقائي» في الإعدادات شغّله لزيو دليفري',
    ],
  };
  const enSteps: Record<Vendor, string[]> = {
    xiaomi: ['Settings → Apps → Manage apps', 'Delivery → Autostart', 'Turn it on, then set Battery saver to No restrictions'],
    huawei: ['Settings → Battery → App launch', 'Delivery → Manage manually', 'Turn on Auto-launch, Secondary launch and Run in background'],
    honor: ['Settings → Battery → App launch', 'Delivery → turn on Auto-launch and Run in background'],
    oppo: ['Settings → Battery → Power saving mode', 'Delivery → Allow background activity', 'Settings → Apps → Auto-start → allow Delivery'],
    realme: ['Settings → Battery → Power saving mode', 'Delivery → Allow background activity', 'App management → Auto-start → allow Delivery'],
    vivo: ['Settings → Battery → Background power consumption', 'Delivery → Allow', 'iManager → App manager → Autostart → allow Delivery'],
    samsung: ['Settings → Battery and device care → Background usage limits', 'Remove Delivery from Sleeping apps', 'Settings → Apps → Delivery → Battery → Unrestricted'],
    transsion: ['Settings → Apps → Delivery', 'Battery → Unrestricted / allow background activity', 'If Phone Master or Power Marathon exists, exclude Delivery from auto-clean'],
    other: ['Settings → Apps → Delivery', 'Battery → Unrestricted', 'If an Autostart switch exists, turn it on for Delivery'],
  };
  return ar ? arSteps[v] : enSteps[v];
}

/** خطوات استثناء البطارية من صفحة التطبيق نفسها. */
export function batterySteps(ar: boolean): string[] {
  return ar
    ? ['دوس على الزرار تحت، هيفتح صفحة «زيو دليفري» في إعدادات الموبايل', 'اختار «البطارية»', 'اختار «بدون قيود» أو «غير مقيّد»']
    : ['Tap the button below to open Delivery in your phone settings', 'Choose Battery', 'Choose Unrestricted'];
}

export function backgroundSteps(ar: boolean): string[] {
  return ar
    ? [
        'دوس «اسمح بالموقع» واختار «وانت بتستخدم التطبيق»',
        'بعدها النظام بيفتح صفحة الإعدادات: اختار «الموقع» ← «اسمح دايمًا»',
        'ارجع للتطبيق، بنقرا الحالة من جديد لوحدنا',
      ]
    : [
        'Tap "Allow location" and pick "While using the app"',
        'The system then opens a settings page: choose Location → Allow all the time',
        'Come back to the app, we re-read the state ourselves',
      ];
}
