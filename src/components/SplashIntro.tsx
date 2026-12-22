import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, View } from 'react-native';

import { color } from '../design/tokens';
import { reportBootTiming, reportSplashBoot } from '../lib/errorReport';
import { Text } from './Text';

/**
 * شاشة البداية: العلامة الشفافة على خلفية التطبيق، والصوت اللي وافق عليه.
 *
 * القواعد اللي الملف ده مبني عليها، كل واحدة منها كانت عيب شخص شافه:
 * - الشاشة بتترسم في مكان واحد بس في الشجرة (app/_layout.tsx)، فوق كل الفروع،
 *   فمفيش حالة في التطبيق تقدر تعيد تركيبها. إعادة التركيب كانت بتخلي الصوت
 *   يبدأ من الأول كل مرة والأنيميشن يرجع لنقطة الصفر، فيبقى الشكل ثابت في عينه.
 * - الصوت بيتشغّل مرة واحدة في التشغيلة: العلامة على مستوى الملف، مش على مستوى
 *   النسخة. والمشغّل بيتقفل بعد ما الصوت يخلص، عشان مفيش حاجة تقدر تستأنفه لما
 *   التطبيق يرجع قدّام.
 * - العلامة شفافة فعلاً (assets/brand-mark.png من غير أي خلفية)، فمفيش مستطيل
 *   كريمي حوالين اللوجو.
 * - أي فشل في الصوت بيتجاهل نفسه: الشاشة بتقفل بعد وقتها بالظبط.
 * - عدد مرات التركيب بيتبعت مرة واحدة في التشغيلة، عشان الرقم يبقى مقاس ومش
 *   مُقدَّر لو رجع تاني.
 */

/**
 * على الويب السبلايش بيتشال أول ما الإطار يترسم.
 *
 * السبب: قياس من متصفح نضيف على ٣٩٠ طلّع السبلايش بيقعد ٣.٢–٥.٩ ثانية، وده أول
 * انطباع عن التطبيق. جزء كبير منه كان الـ٢.٤ ثانية الثابتة دي (أنيميشن + صوت)،
 * وموقع مش محتاج يتفرّج على أنيميشن كل مرة يفتح فيها اللينك. الموبايل بيفضل
 * زي ما هو.
 */
const IS_WEB = Platform.OS === 'web';
const TOTAL_MS = IS_WEB ? 350 : 2400;
const SOUND_MS = 1455;
const RELEASE_MS = SOUND_MS + 400;

/** الصوت اشتغل في التشغيلة دي؟ العلامة دي على مستوى الملف، مش على مستوى النسخة. */
let soundStarted = false;
/** كام نسخة من الشاشة اتركبت في التشغيلة دي. */
let mountCount = 0;
/** التقرير بيتبعت مرة واحدة بس. */
let bootReported = false;

export function SplashIntro({ onDone }: { onDone: () => void }) {
  const [hidden, setHidden] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;
  const markFade = useRef(new Animated.Value(0)).current;
  const markScale = useRef(new Animated.Value(0.92)).current;
  const markRise = useRef(new Animated.Value(-22)).current;
  const titleFade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    mountCount += 1;
    // التطبيق فتح فعلًا: الحارس اللي في pwa-head.html بيقفل بعلامة دي، وبيمسح
    // عدّاد إعادة المحاولة عشان فشل تاني بعد كده (نشر جديد مثلاً) يبقى ليه محاولة.
    (globalThis as { __ZEWOO_MOUNTED?: boolean }).__ZEWOO_MOUNTED = true;
    try {
      sessionStorage.removeItem('zewoo-boot-reload');
    } catch {
      // متصفح منع الـstorage: مفيش حاجة تتعمل، الحارس بيشتغل من غير العدّاد.
    }
    // زمن البداية: من أول التحميل لحد هنا (أول رسم للتطبيق). على الويب
    // performance.now() محسوب من navigationStart، وعلى الموبايل من تشغيل العملية.
    const perf = (globalThis as { performance?: { now?: () => number; getEntriesByType?: (t: string) => Array<{ name: string; startTime: number }> } }).performance;
    const bootMs = typeof perf?.now === 'function' ? perf.now() : 0;
    let bootNote: string | null = null;
    try {
      const paints = perf?.getEntriesByType?.('paint') ?? [];
      const fcp = paints.find((p) => p.name === 'first-contentful-paint');
      const nav = (perf?.getEntriesByType?.('navigation') ?? [])[0] as unknown as { domContentLoadedEventEnd?: number } | undefined;
      if (fcp || nav) bootNote = `fcp=${Math.round(fcp?.startTime ?? 0)};dcl=${Math.round(nav?.domContentLoadedEventEnd ?? 0)}`;
    } catch {
      bootNote = null;
    }

    let finished = false;
    let releaseTimer: ReturnType<typeof setTimeout> | null = null;

    // عدّاد الفتح بيتسجل **بعد** الرسم، مش في مساره: النداء ده بيعمل
    // `auth.getUser()` + insert، وكان بياخد ~٢ ثانية ويحجز وصلة من الستة
    // بتوع المتصفح، فتأخير نداءات الشاشة اللي جنبه (order_bill مثلاً).
    const reportBoot = () => {
      if (bootReported) return;
      bootReported = true;
      const run = () => {
        reportSplashBoot(mountCount).catch(() => undefined);
        // نفس الفتحة، نفس النداء المؤجَّل: قياس الزمن مع عدّاد الفتح.
        reportBootTiming(bootMs, bootNote).catch(() => undefined);
      };
      const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
      if (typeof idle === 'function') idle(run, { timeout: 4000 });
      else setTimeout(run, 2500);
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      reportBoot();
      Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: true }).start(() => {
        setHidden(true);
        onDone();
      });
    };

    // الصوت: مرة واحدة في التشغيلة، في try/catch ومش بنستنى نتيجته.
    // على الويب مفيش صوت: المتصفح بيمنعه قبل أي تفاعل، ومحاولته بتأخّر الفتح.
    if (!IS_WEB && !soundStarted) {
      soundStarted = true;
      (async () => {
        try {
          const audio = await import('expo-audio');
          await audio.setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false });
          const player = audio.createAudioPlayer(require('../../assets/splash-sound.mp3'));
          player.play();
          // بعد ما الصوت يخلص بنقفل المشغّل: مشغّل مفتوح بيفضل مسجّل عند موديول
          // الصوت، والموديول بيعيد تشغيل أي مشغّل موقوف لما التطبيق يرجع قدّام.
          releaseTimer = setTimeout(() => {
            try {
              player.release?.();
            } catch {
              // مقفول خلاص: مفيش حاجة تتعمل.
            }
          }, RELEASE_MS);
        } catch {
          // مفيش صوت: مش سبب يمنع الفتح.
        }
      })();
    }

    Animated.parallel([
      Animated.timing(markFade, { toValue: 1, duration: 380, useNativeDriver: true }),
      Animated.timing(markScale, {
        toValue: 1,
        duration: 760,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(markRise, {
        toValue: 0,
        duration: 760,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(220),
        Animated.timing(titleFade, { toValue: 1, duration: 480, useNativeDriver: true }),
      ]),
    ]).start();

    // السقف الزمني: الشاشة بتقفل حتى لو الصوت لسه شغال.
    const timer = setTimeout(finish, TOTAL_MS);
    return () => {
      clearTimeout(timer);
      if (releaseTimer) clearTimeout(releaseTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (hidden) return null;

  return (
    <Animated.View style={[styles.fill, { opacity: fade }]} pointerEvents="none">
      <Animated.View
        style={{
          opacity: markFade,
          transform: [{ translateX: markRise }, { scale: markScale }],
        }}>
        <Image source={require('../../assets/brand-mark.png')} style={styles.mark} resizeMode="contain" />
      </Animated.View>
      <Animated.View style={{ opacity: titleFade }}>
        <Text style={styles.name}>زيو دليفري</Text>
        <Text style={styles.line}>حاجة من أي مكان، لحد بابك</Text>
      </Animated.View>
      <View style={styles.spacer} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: {
    // بدل StyleSheet.absoluteFillObject: النوع ده مش موجود في أنواع react-native
    // الجديدة، والبناء بقى بيفشل عليه بعد ما اتضاف فحص الأنواع.
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // نفس خلفية سبلاش النظام (نفس color.bg)، فمفيش وميض أبيض بين الاتنين.
    backgroundColor: color.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    zIndex: 50,
  },
  // العلامة شفافة، فمفيش زاوية ولا خلفية حوالين اللوجو.
  mark: { width: 150, height: 150 },
  name: { fontSize: 26, fontWeight: '800', color: color.ink, textAlign: 'center' },
  line: { fontSize: 14, color: color.muted, textAlign: 'center', marginTop: 6 },
  spacer: { height: 1 },
});
