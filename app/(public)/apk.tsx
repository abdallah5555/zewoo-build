import { useEffect } from 'react';
import { Platform } from 'react-native';

import { APK_URL } from '../../src/components/DownloadPage';
import { Btn, Card, H1, P, Screen } from '../../src/components/ui';

/**
 * /apk كان بيرجّع «Unmatched Route»: الناس كانت بتكتبه بإيدها أو اللينك
 * كان منتشر، ومفيش مسار بالاسم ده. المسار ده بيحوّل على ملف الـAPK الحقيقي
 * بدل صفحة الخطأ، وفيه زرار احتياطي لو التحويل اتمنع.
 */
export default function ApkRoute() {
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.replace(APK_URL);
    }
  }, []);

  return (
    <Screen>
      <H1>نزّل التطبيق</H1>
      <Card>
        <P>بنحوّلك على ملف التطبيق… لو ما بدأش لوحده، دوس الزرار ده.</P>
        <Btn
          label="حمّل التطبيق"
          onPress={() => {
            if (typeof window !== 'undefined') window.location.href = APK_URL;
          }}
        />
      </Card>
    </Screen>
  );
}
