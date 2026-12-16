import Constants from 'expo-constants';

// النسخة اللي الشخص بيشوفها في «حسابي» واللي بتتبعت في تقرير الخطأ: مصدر واحد،
// عشان الشاشة ما تقولش 0.1.0 والتقرير يقول حاجة تانية، وما تفضلش «—» على الويب.
export function appVersionLabel(): string {
  return (
    process.env.EXPO_PUBLIC_APP_VERSION ||
    Constants.expoConfig?.version ||
    (Constants as unknown as { nativeAppVersion?: string }).nativeAppVersion ||
    '—'
  );
}

/**
 * الـruntime اللي التطبيق شغال عليه فعلًا، مش اللي في الكود: من `expo-constants`
 * بعد ما الحزمة تتقرا. السطر ده هو اللي بيقول للناس هل التحديث التلقائي وصل
 * ولا لسه على الـruntime القديم.
 */
export function appRuntimeLabel(): string {
  const c = Constants as unknown as { expoConfig?: { runtimeVersion?: string | { policy?: string } }; runtimeVersion?: string };
  const fromConfig = c.expoConfig?.runtimeVersion;
  if (typeof fromConfig === 'string' && fromConfig) return fromConfig;
  if (typeof c.runtimeVersion === 'string' && c.runtimeVersion) return c.runtimeVersion;
  return '—';
}
