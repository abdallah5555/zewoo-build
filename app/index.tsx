import { useEffect } from 'react';
import { ActivityIndicator, Image, Platform, StyleSheet, View } from 'react-native';

import { color } from '../src/design/tokens';

/**
 * الجذر على الويب بيفتح **التطبيق نفسه** (شاشة العميل)، مش صفحة تحميل:
 * أول حاجة أي حد بيشوفها تبقى المتجر. لينك «نزّل التطبيق» بقى بانر صغير
 * جوّه شاشة العميل، والنسخة الكاملة على `/download`.
 * على الموبايل (الأبك) زي ما هو بالحرف: سبينر، والحارس في _layout بيوديه لشاشته.
 */
export default function Index() {
  // التطبيق المثبت على الشاشة الرئيسية بيفتح على الجذر. لو الجهاز لسه شايل
  // start_url القديم، منخليهوش يقف على صفحة التحميل: بندخّله التطبيق.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const standalone =
      (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
      // سفاري على الآيفون بيقولها كده.
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) window.location.replace('/sign-in');
    // المتصفح العادي: التطبيق مش صفحة تحميل.
    else window.location.replace('/customer');
  }, []);

  if (Platform.OS === 'web') return null;

  return (
    <View style={styles.container}>
      <Image source={require('../assets/brand-mark.png')} style={styles.mark} resizeMode="contain" />
      <ActivityIndicator color={color.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, backgroundColor: color.bg },
  // العلامة شفافة: مفيش مستطيل كريمي حوالين اللوجو.
  mark: { width: 120, height: 120 },
});
