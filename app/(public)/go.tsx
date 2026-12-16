import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { Btn, H1, Note, P, Screen } from '../../src/components/ui';

/**
 * لينك واحد في إشعار تليجرام: بيفتح التطبيق لو متسطّب، وبيروح لشاشة الأوبس على الويب لو مش متسطّب.
 *
 * الرابط: /go?p=<رقم العميل>
 * على الويب: بنجرّب delivery:///admin/whatsapp/<رقم>، ولو التطبيق خد الشاشة (الصفحة اتخفت)
 * بنبطّل البديل. لو لسه ظاهرة بعد ثانية، بنروح لصفحة الويب لنفس المحادثة.
 * جوه التطبيق نفسه: بنروح للمحادثة على طول.
 */
const SCHEME = 'delivery';

const digitsOf = (value: string) => value.replace(/[^0-9]/g, '').slice(0, 15);

export default function GoToConversation() {
  const { p } = useLocalSearchParams<{ p?: string }>();
  const phone = digitsOf(String(p ?? ''));
  const webPath = `/admin/whatsapp/${phone}`;
  const [triedApp, setTriedApp] = useState(false);

  useEffect(() => {
    if (!phone) return;

    if (Platform.OS !== 'web') {
      router.replace(webPath as never);
      return;
    }

    const doc = (globalThis as any).document;
    const win = (globalThis as any).window;
    if (!doc || !win) return;

    let left = false;
    const onHide = () => {
      if (doc.hidden) left = true;
    };
    doc.addEventListener('visibilitychange', onHide);

    const attempt = setTimeout(() => {
      try {
        win.location.href = `${SCHEME}:///admin/whatsapp/${phone}`;
        setTriedApp(true);
      } catch (_) {
        // المتصفح رفض الـ scheme: البديل تحت هيعمل شغله.
      }
    }, 80);

    // البديل بيحصل دايماً بعد ثانية ونص: لو المتصفح عرض "افتح التطبيق؟"
    // الصفحة بتتخفي وده ما كانش بيمنع البديل قبل كده، فيبقى الشخص واقف
    // على نفس الشاشة ومش عارف يعمل إيه.
    const fallback = setTimeout(() => {
      win.location.replace(webPath);
    }, 1500);

    return () => {
      clearTimeout(attempt);
      clearTimeout(fallback);
      doc.removeEventListener('visibilitychange', onHide);
    };
  }, [phone, webPath]);

  if (!phone) {
    return (
      <Screen>
        <H1>اللينك ناقص</H1>
        <P muted>اللينك محتاج رقم العميل. افتح التحويل من شاشة الأوبس.</P>
      </Screen>
    );
  }

  return (
    <Screen>
      <H1>بنجهّز المحادثة…</H1>
      <P muted>لو التطبيق متسطّب على الموبايل هيفتح لوحده، ولو مش متسطّب هتفتح في المتصفح.</P>
      {triedApp ? (
        <View style={{ gap: 12, marginTop: 12 }}>
          <Btn label="افتح في التطبيق" onPress={() => { (globalThis as any).window.location.href = `${SCHEME}:///admin/whatsapp/${phone}`; }} />
          <Note>لو التطبيق مفتحش لوحده، دوس الزرار ده.</Note>
        </View>
      ) : null}
      <View style={{ marginTop: 16 }}>
        <Btn label="افتح في المتصفح" kind="ghost" onPress={() => router.replace(webPath as never)} />
      </View>
    </Screen>
  );
}
