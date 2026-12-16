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
