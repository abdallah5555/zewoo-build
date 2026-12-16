import { Platform } from 'react-native';
import * as Updates from 'expo-updates';

/** سطر صغير بيقول أي نسخة شغالة: التحديث (أول ٨ حروف) أو "مدمجة" لو من الـ APK نفسه. */
export function buildLine(): string {
  if (Platform.OS === 'web') return 'نسخة الويب';
  try {
    const id = Updates.updateId ? Updates.updateId.slice(0, 8) : null;
    const runtime = Updates.runtimeVersion ?? '?';
    if (Updates.isEmbeddedLaunch) return `نسخة التطبيق · إصدار ${runtime}`;
    return `تحديث OTA ${id ?? ''} · إصدار ${runtime}`;
  } catch {
    return 'النسخة مش معروفة';
  }
}
