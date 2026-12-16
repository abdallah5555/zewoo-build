import { useEffect } from 'react';
import { ActivityIndicator, Image, Platform, StyleSheet, View } from 'react-native';

import DownloadPage from '../src/components/DownloadPage';
import { color } from '../src/design/tokens';

/**
 * الجذر بقى صفحة التحميل على الويب: اللينك اللي على فيسبوك بيفتح على طول
 * التحميل، مش على سبينر التطبيق. على الموبايل (الأبك) زي ما هو بالحرف:
 * سبينر، والحارس في _layout هو اللي بيوديه لشاشته.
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
  }, []);

  if (Platform.OS === 'web') return <DownloadPage />;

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
