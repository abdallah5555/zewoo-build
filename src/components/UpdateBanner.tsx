import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';

import { Btn, P } from './ui';
import { color } from '../design/tokens';

const SEEN_UPDATE_KEY = 'delivery.last-seen-update';

/**
 * سطر واحد بعد ما التطبيق يتحدّث لوحده عند الفتح: "اتحدث لآخر نسخة".
 * بيظهر مرة واحدة لكل تحديث جديد (بنخزّن آخر رقم تحديث شافه)، ومن التشغيلة
 * الأولى بعد التثبيت مفيش حاجة لأنها النسخة اللي جوّه التطبيق نفسه.
 */
function UpdatedLine({ force }: { force?: boolean }) {
  const [show, setShow] = useState(!!force);
  useEffect(() => {
    if (force || Platform.OS === 'web' || !Updates.isEnabled || Updates.isEmbeddedLaunch || !Updates.updateId) return;
    const id = Updates.updateId;
    let alive = true;
    (async () => {
      try {
        const seen = await AsyncStorage.getItem(SEEN_UPDATE_KEY);
        if (seen === id) return;
        await AsyncStorage.setItem(SEEN_UPDATE_KEY, id);
        if (alive) setShow(true);
      } catch (_) {
        // التخزين مش شغال: ما نظهرش حاجة بدل ما نكررها كل مرة.
      }
    })();
    return () => {
      alive = false;
    };
  }, [force]);
  if (!show) return null;
  // الشريط ده بيلزق في أول الشاشة، فمن غير الـinset بيقعد تحت شريط الموبايل
  // نفسه: الساعة والأيقونات بتترسم فوقه بالحبر الغامق على أخضر غامق ومحدش
  // بيقراها. وطول ما الشريط ظاهر، شريط الموبايل لازم يبقى فاتح.
  const insets = useSafeAreaInsets();
  return (
    <>
      <StatusBar style="light" />
      <View style={{ backgroundColor: color.success, paddingTop: insets.top + 8, paddingBottom: 8, paddingHorizontal: 14, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <P style={{ color: color.white }}>اتحدث لآخر نسخة</P>
        <Btn label="تمام" kind="ghost" small onPress={() => setShow(false)} />
      </View>
    </>
  );
}

/**
 * على الويب كل نشر بيدّي أسماء ملفات جديدة. لو الصفحة اللي مفتوحة عند العميل
 * اتفتحت على نشر قديم، أول شاشة بعد النشر بتفشل تحممّل الملف الجديد وبتظهر
 * رسالة إنجليزي. بدل ما نعمل reload لوحدنا (وده ممكن يقطع أوردر في نصه)،
 * بنقرا رقم النسخة من sw.js وبنقول للعميل بالعربي إن فيه نسخة جديدة.
 */
async function webBuildId(): Promise<string | null> {
  try {
    const res = await fetch(`/sw.js?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const text = await res.text();
    const match = /const VERSION = '([^']+)'/.exec(text);
    return match ? match[1] : null;
  } catch (_) {
    return null;
  }
}

/** كل قد إيه بنسأل السيرفر لو فيه نسخة جديدة. ربع ساعة كفاية. */
const CHECK_EVERY_MS = 15 * 60 * 1000;

/**
 * تحديث التطبيق من غير ما ينزل نسخة جديدة من المتجر.
 *
 * النسخة اللي على الموبايل بتقدر تنزّل نسخة JavaScript جديدة في الخلفية،
 * لكن من غير الشريط ده التحديث بينزل وبيتطبق لوحده في المرة الجاية،
 * والناس مش عارفة إن فيه حاجة جديدة. هنا بنقول للشخص إن فيه تحديث مستني
 * وبنديله زرار يفتح النسخة الجديدة على طول.
 *
 * على الويب مفيش تحديثات من النوع ده: الصفحة بتتحدث لوحدها مع أول تحميل.
 */
export function UpdateBanner() {
  // معاينة الشكل من غير ما ننشر تحديث حقيقي: بنبني نسخة الويب بالمتغير ده.
  const preview = process.env.EXPO_PUBLIC_UPDATE_BANNER_PREVIEW === '1';
  const [ready, setReady] = useState(preview);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const checking = useRef(false);

  // الويب: بنقارن رقم النسخة اللي الصفحة اتبنت عليه باللي على السيرفر.
  const [webStale, setWebStale] = useState(false);
  const webLoaded = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let alive = true;
    const look = async () => {
      const id = await webBuildId();
      if (!alive || !id) return;
      if (webLoaded.current == null) {
        webLoaded.current = id;
        return;
      }
      if (id !== webLoaded.current) setWebStale(true);
    };
    look();
    const timer = setInterval(look, 120000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const check = useCallback(async () => {
    if (Platform.OS === 'web' || !Updates.isEnabled || checking.current) return;
    checking.current = true;
    try {
      const found = await Updates.checkForUpdateAsync();
      if (!found.isAvailable) return;
      await Updates.fetchUpdateAsync();
      setReady(true);
      setDismissed(false);
    } catch (_) {
      // مفيش نت أو السيرفر مش بيرد: ما نزعجش حد بخطأ مش بتاعه.
    } finally {
      checking.current = false;
    }
  }, []);

  useEffect(() => {
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [check]);

  if (Platform.OS === 'web') {
    if (!webStale) return null;
    return (
      <View style={{ backgroundColor: color.ink, paddingHorizontal: 14, paddingVertical: 12, gap: 8 }}>
        <P style={{ color: color.white }}>
          فيه نسخة جديدة من زيو دليفري. خلّص اللي في إيدك الأول، وبعدين دوس تحديث.
        </P>
        <View style={{ flexDirection: 'row-reverse', gap: 8 }}>
          <Btn label="حدّث دلوقتي" small onPress={() => window.location.reload()} />
          <Btn label="بعدين" kind="ghost" small onPress={() => setWebStale(false)} />
        </View>
      </View>
    );
  }

  const updatedPreview = process.env.EXPO_PUBLIC_UPDATED_LINE_PREVIEW === '1';
  if (!ready || dismissed) return <UpdatedLine force={updatedPreview} />;

  return (
    <>
    <UpdatedLine force={updatedPreview} />
    <View style={{ backgroundColor: color.ink, paddingHorizontal: 14, paddingVertical: 12, gap: 8 }}>
      <P style={{ color: color.white }}>فيه تحديث جديد للتطبيق. دوس تحديث وهيفتح على النسخة الجديدة.</P>
      {error ? <P style={{ color: color.dangerSoft }}>{error}</P> : null}
      <View style={{ flexDirection: 'row-reverse', gap: 8 }}>
        <Btn
          label={busy ? 'بيحدّث…' : 'حدّث دلوقتي'}
          small
          onPress={async () => {
            setBusy(true);
            setError(null);
            try {
              await Updates.reloadAsync();
            } catch (_) {
              setError('مش قادر يفتح النسخة الجديدة. اقفل التطبيق وافتحه تاني.');
              setBusy(false);
            }
          }}
        />
        <Btn label="بعدين" kind="ghost" small onPress={() => setDismissed(true)} />
      </View>
    </View>
    </>
  );
}
