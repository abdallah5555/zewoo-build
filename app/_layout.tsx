// الحارس ده لازم يتحمّل قبل أي حاجة تانية، ومن غير أي استيراد جواه: هو اللي
// بيمسك الكراش اللي بيحصل وقت تحميل الوحدات، زي اللي ضيّع كل بناءات الليلة.
import '../src/lib/crashGuard';
import { Platform } from 'react-native';
import { color, radius, type } from '../src/design/tokens';
import { Stack, usePathname, useRouter, useSegments } from 'expo-router';
import { isAccountPage } from '../src/lib/routeAccess';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  StyleSheet,
  TouchableOpacity,
  View
} from 'react-native';

import { AuthProvider, useAuth } from '../src/lib/auth';
import { supabase } from '../src/lib/supabase';
import { BasketProvider } from '../src/lib/basket';
import { askForBiometricsDetailed, biometricsAvailable } from '../src/lib/biometrics';
import { buildLine } from '../src/lib/buildInfo';
import { loadFonts } from '../src/design/fonts';
import { reportScreenOpen } from '../src/lib/errorReport';
import { I18nProvider, useI18n } from '../src/lib/i18n';
import { lockState, markUnlocked, note, onUnlocked, promptLog, promptSummary } from '../src/lib/lockState';
import { biometricLockOn, setBiometricLock } from '../src/lib/remember';
import {
  pushStateLine,
  registerPushToken,
  requestNotificationPermission,
  installBackgroundReceiptHandler,
  watchNotificationReceipts,
  watchNotificationTaps,
} from '../src/lib/push';
import { hasSeenFirstRun } from '../src/lib/firstRun';
import { FirstRunPermissions } from '../src/components/FirstRunPermissions';
import { currentScreenPath, flushQueuedReports, installErrorHandler, noteAction, reportError, setCurrentScreen } from '../src/lib/errorReport';
import { crashScreen } from '../src/lib/crashGuard';
import { SplashIntro } from '../src/components/SplashIntro';
import { acceptAvailabilityNudge } from '../src/lib/courier';
import { isShopSide, roleHome } from '../src/lib/roles';
import { UpdateBanner } from '../src/components/UpdateBanner';
import { Text } from '../src/components/Text';
import DownloadPage from '../src/components/DownloadPage';
import { hasShopMembership } from '../src/lib/shops';

function BiometricLock({ onOpen }: { onOpen: () => void }) {
  const { t, text } = useI18n();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<false | string>(false);
  const inFlight = useRef(false);

  const [showLog, setShowLog] = useState(false);
  const autoTried = useRef(false);
  const mountId = useRef(Math.random().toString(36).slice(2, 6));

  async function unlock(source: string) {
    // اتفتح خلاص في التشغيلة دي: ما نفتحش نافذة تانية حتى لو الشاشة اتعملت من جديد.
    if (lockState.settled) {
      onOpen();
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    // askForBiometricsDetailed بتشترك في النافذة المفتوحة لو فيه واحدة شغالة،
    // فنسختين من الشاشة ما بيفتحوش نافذتين.
    const answer = await askForBiometricsDetailed(t('biometricPrompt'), `${source}@${mountId.current}`, t('cancel'));
    inFlight.current = false;
    setBusy(false);
    if (answer.ok) {
      markUnlocked();
      onOpen();
      return;
    }
    // النظام سحب النافذة (التطبيق رجع قدّام / النشاط اتعمل من جديد): نعيد السؤال
    // مرة واحدة بنفسنا بدل ما نستنى دوسة، لأن الشخص عمل اللي عليه.
    if (answer.interrupted && !autoTried.current) {
      autoTried.current = true;
      setTimeout(() => {
        if (!lockState.settled) unlock('lock-auto');
      }, 500);
      return;
    }
    if (answer.error !== 'app_cancel') setFailed(answer.error ?? 'fail');
  }

  useEffect(() => {
    note('lock screen shown');
    unlock('lock-mount');
    // بنسجّل حركة التطبيق: لو النشاط اتعمل من جديد والنافذة مفتوحة، ده اللي
    // بيعمل نسخة تانية من الشاشة.
    const sub = AppState.addEventListener('change', (state) => note(`app ${state}`));
    return () => {
      sub.remove();
      note('lock screen closed');
    };
    // Runs once when the lock appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.lock}>
      <Text style={styles.lockBrand}>زيو دليفري</Text>
      <Text style={[styles.lockBody, text]}>{t('unlockBody')}</Text>
      {failed ? (
        <Text style={[styles.lockError, text]}>{failed === 'lockout' ? t('unlockLockout') : t('unlockWithFingerprint')}</Text>
      ) : null}
      <TouchableOpacity style={styles.lockButton} onPress={() => unlock('lock-button')} disabled={busy}>
        <Text style={styles.lockButtonText}>{busy ? t('loading') : t('unlockButton')}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onLongPress={() => setShowLog((v) => !v)}
        delayLongPress={600}
        activeOpacity={1}>
        <Text style={styles.buildLine}>{buildLine()}</Text>
      </TouchableOpacity>
      {showLog ? (
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Text style={styles.buildLine}>{promptSummary()}</Text>
          {promptLog.map((l, i) => (
            <Text key={i} style={styles.buildLine}>
              {l}
            </Text>
          ))}
        </View>
      ) : null}
      <TouchableOpacity
        onPress={async () => {
          await setBiometricLock(false);
          markUnlocked();
          await signOut().catch(() => undefined);
          onOpen();
        }}>
        <Text style={[styles.lockLink, text]}>{t('usePasswordInstead')}</Text>
      </TouchableOpacity>
    </View>
  );
}


/** على الويب بس: نقول للشاشة اللي في الـ HTML إن أول شاشة بقت جاهزة تترسم. */
function onWebFirstPaint(): void {
  if (Platform.OS !== 'web') return;
  const w = globalThis as unknown as { __deliveryReady?: boolean };
  if (w.__deliveryReady) return;
  w.__deliveryReady = true;
}

function RootNavigator() {
  const { session, profile, loading, boot, retryBoot } = useAuth();
  const segments = useSegments();
  // المسار الحقيقي، مش قالب الراوت: «(courier)/basket/[id]» بتقول إن حاجة فشلت،
  // و«(courier)/basket/8f2…» بتقول على أي سلة، وده اللي بيخلي التقرير ينفع.
  const pathname = usePathname();
  // الجذر على الويب بقى صفحة التحميل: مفتوحة لأي حد، من غير تسجيل دخول، ومن
  // غير ما تستنى الـboot ولا تعدّي على شاشة الأذونات ولا شاشة الكراش. الزائر
  // اللي جاي من فيسبوك على نت ضعيف لازم يشوف الصفحة.
  const webRoot = Platform.OS === 'web' && pathname === '/';
  // المسار الحالي بيتسجل مع أي تقرير خطأ: التقرير لازم يقول الشاشة، مش الستاك بس.
  useEffect(() => {
    setCurrentScreen((pathname || '').replace(/^\//, '') || segments.join('/') || '/');
  }, [segments]);
  // زمن فتح كل شاشة: من تغيير المسار لحد تركيب الشاشة الجديدة، مرة لكل مسار
  // في الفتحة. بيتبعت لـ`boot_metrics` عشان الأرقام تيجي من الجهاز نفسه.
  const lastNav = useRef<{ at: number; screen: string } | null>(null);
  const timedScreens = useRef<Set<string>>(new Set());
  useEffect(() => {
    const now = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const prev = lastNav.current;
    lastNav.current = { at: now, screen: pathname || '/' };
    if (!prev || prev.screen === (pathname || '/')) return;
    if (timedScreens.current.has(pathname || '/')) return;
    timedScreens.current.add(pathname || '/');
    // بنسجّل الشاشات البطيئة بس (أكتر من ١٫٥ ثانية): الشاشة السريعة مش محتاجة
    // صف، والصفوف دي بتتكتب في القاعدة على حساب كل فتحة — والسقف اليومي
    // لسوبابيز بيتاكل من الإيجرس مش من التخزين.
    if (now - prev.at >= 1500) {
      reportScreenOpen(pathname || '/', now - prev.at, prev.screen).catch(() => undefined);
    }
  }, [pathname]);
  const router = useRouter();
  const [locked, setLocked] = useState(false);
  const [checkedLock, setCheckedLock] = useState(false);
  // شاشة البداية بالصوت بتشتغل مرة واحدة في التشغيلة، وفوق كل حاجة.
  const [introDone, setIntroDone] = useState(false);
  // أول مرة بعد التنزيل: شاشة الأذونات قبل أي حاجة تانية.
  const [firstRunDone, setFirstRunDone] = useState<boolean | null>(null);

  useEffect(() => {
    hasSeenFirstRun().then(setFirstRunDone);
  }, []);

  // A phone that has the fingerprint lock switched on asks for it before the
  // session is shown. A build without the native module never gets here.
  useEffect(() => {
    let active = true;
    (async () => {
      if (!session || lockState.settled) {
        if (active) setCheckedLock(true);
        return;
      }
      // قفل البصمة ما يقفش الفتح: لو ما ردّش في ٣ ثواني بنكمل من غيره.
      const slow = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000));
      const wanted = await Promise.race([biometricLockOn().catch(() => false), slow]);
      if (wanted) {
        const available = await Promise.race([biometricsAvailable().catch(() => false), slow]);
        if (available && active) {
          note('lock on');
          setLocked(true);
        }
        else markUnlocked();
      } else {
        markUnlocked();
      }
      if (active) setCheckedLock(true);
    })();
    return () => {
      active = false;
    };
    // على الـ id مش على كائن الجلسة: الكائن بيتبدل مع كل تجديد من غير ما حد يتغير.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  // القفل بيتفتح على مستوى التشغيلة مش على مستوى الشاشة: لو الشاشة اتعملت من
  // جديد (أو النشاط نفسه اتعاد) والنسخة القديمة هي اللي نجحت، الحدث بيوصل هنا.
  useEffect(
    () =>
      onUnlocked(() => {
        note('lock cleared by unlock event');
        setLocked(false);
      }),
    []
  );

  // السؤال عن الإذن أول ما التطبيق يفتح، من غير ما نستنى تسجيل دخول: النظام
  // بيرفع النافذة مرة واحدة، فلو ضاعت بنستنى تثبيت جديد. بيتأجل بس لحد ما قفل
  // البصمة يتفتح، لأن النافذتين مع بعض النظام بيلغي واحدة منهم.
  useEffect(() => {
    if (!checkedLock || locked) return;
    requestNotificationPermission().then(() => note(pushStateLine()));
  }, [checkedLock, locked]);

  // والتوكن بيتسجّل على الحساب أول ما تبقى فيه جلسة.
  useEffect(() => {
    if (!session) return;
    registerPushToken().then(() => note(pushStateLine()));
  }, [session]);

  // اللي اتخزن وهو أوفلاين بيتبعت أول ما التطبيق يفتح والنت موجود.
  useEffect(() => {
    if (!session) return;
    flushQueuedReports().catch(() => undefined);
  }, [session]);

  // أي خطأ JS أو promise مرفوض بيتسجل في app_errors، والتطبيق بيكمل.
  useEffect(() => {
    installErrorHandler(() => pathname || `/${(segments ?? []).join('/')}`);
    // نفس الشاشة بتتسجل للحارس اللي شغال من أول التحميل، عشان تقرير الكراش
    // يقول «فين» حتى لو الكراش حصل قبل ما الشاشة دي تتسجل في errorReport.
    crashScreen(pathname || `/${(segments ?? []).join('/')}`);
    noteAction(`screen ${pathname || `/${(segments ?? []).join('/')}`}`);
  }, [segments]);

  // حد طلب يكلم حد: دوسة على الإشعار تفتح محادثة العميل على طول.
  useEffect(() => {
    if (!session || !profile) return;
    const stopTaps = watchNotificationTaps({
      onWaPhone: (phone) => {
        if (profile.role !== 'ops') return;
        router.push({ pathname: '/admin/whatsapp/[phone]', params: { phone } });
      },
      // كل إشعار بيفتح الجانب بتاعه: المحل على لوحة الطلبات، العميل على طلبه، المندوب على سلته.
      onOrder: (orderId, side, nudge) => {
        const isOps = profile.role === 'ops';
        if (nudge) {
          // بيقبله ويفتحله السلة على طول، ومن غير ما يشوف رسالة خطأ لو اتأخر.
          acceptAvailabilityNudge(orderId)
            .then(() => router.push(`/basket/${orderId}` as never))
            .catch(() => router.push('/courier' as never));
          return;
        }
        // الأوبس بيشوف الطلب في شاشة الإدارة: الدوسة على إشعار طلب
        // كانت بترميه على سلة المندوب، والتطبيق يرجع يرميه على الرئيسية.
        if (isOps) {
          router.push(`/admin/order/${orderId}` as never);
          return;
        }
        // المحل: إشعار الطلب بيوصله من غير side، وكان بيترمي على شاشة العميل
        // فالتطبيق يرجّعه للرئيسية. لوحة الطلبات هي المكان الصح.
        if (side === 'shop' || profile.role === 'shop' || profile.role === 'cook') {
          router.push('/orders' as never);
          return;
        }
        if (side === 'courier' || (side == null && (profile.role === 'courier' || isOps))) {
          router.push(`/basket/${orderId}` as never);
          return;
        }
        router.push(`/order/${orderId}` as never);
      },
    });
    // تسجيل وصول الإشعار على الجهاز: دليل إن الإشعار وصل، من غير ما نسأل صاحبه.
    const stopReceipts = watchNotificationReceipts();
    return () => {
      stopTaps();
      stopReceipts();
    };
  }, [session, profile, router]);

  useEffect(() => {
    if (loading) return;

    const inOpenGroup = webRoot || segments[0] === '(auth)' || segments[0] === '(public)';

    if (!session) {
      if (!inOpenGroup) {
        router.replace('/sign-in');
      }
      return;
    }

    // Signed in but the profile row has not loaded yet: stay on the splash.
    if (!profile) return;

    // The policy pages stay readable after signing in: people open them from a
    // link or a store listing, and being bounced to the home screen looks broken.
    const signingUp = segments[0] === 'start';
    const inPublic = segments[0] === '(public)';
    // حساب بقى مندوب ومحتفظ بواجهة العميل: الاتنين مفتوحين ليه.
    // مندوب أو محل عنده also_customer: بيقدر يستخدم اطلبلي كعميل، ومن غير ما يفقد شاشته.
    const keptCustomer = profile.also_customer === true && (profile.role === 'courier' || profile.role === 'shop' || profile.role === 'cook');
    const wantsShop = segments[0] === '(shop)';
    // المطبخ البيتي مالوش جروب شاشات لوحده: شغال جوه جروب المحل.
    const shopSide = isShopSide(profile.role);
    // عميل بيشتغل في محل: حسابه بيفضل عميل، وبيدخل جانب المحل من سويتش «محلي».
    // «حسابي» مش شاشة عميل بس: كل دور بيحتاج يشوف بياناته ويسجّل خروج.
    // الشاشة مستضافة في جروب (customer) فمسارها `/profile`، وكانت بتترمي
    // لصفحة الدور لأي دور تاني — يعني المندوب وصاحب المحل مالهمش تسجيل خروج.
    const accountPage = isAccountPage(segments, pathname);
    const allowed =
      accountPage ||
      segments[0] === `(${profile.role})` ||
      (shopSide && wantsShop) ||
      (keptCustomer && segments[0] === '(customer)') ||
      (wantsShop && profile.role === 'customer');
    if (wantsShop && profile.role === 'customer') {
      (async () => {
        if (!(await hasShopMembership())) router.replace('/customer');
      })();
    }
    if (!allowed && !signingUp && !inPublic && !webRoot) {
      router.replace(roleHome(profile.role));
    }
  }, [loading, session, profile, segments, router, webRoot]);

  // الفتح وقف: بنقول للشخص اللي يقدر يعمله، مش اسم الخطوة الجوّانية.
  // «فتح الجلسة» كلام مبرمجين، وصاحب محل بيقراها فيفتكر إن حسابه فيه مشكلة.
  // المحاولة التانية بتحصل لوحدها قبل الشاشة دي.
  if (boot.error && !webRoot) {
    return (
      <View style={styles.crash}>
        <Text style={styles.crashTitle}>مش قادرين نفتح التطبيق</Text>
        <Text style={styles.crashBody}>
          النت قطع أو السيرفر مش بيرد. جرّب تاني، ولو فضل كده استنى دقيقة وافتح التطبيق من جديد.
        </Text>
        <Text style={styles.crashCode}>{String(boot.error).slice(0, 200)}</Text>
        <TouchableOpacity style={styles.lockButton} onPress={retryBoot}>
          <Text style={styles.lockButtonText}>جرّب تاني</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // القفل قبل شاشة التحميل: لو حالة الدخول اتحدثت والشاشة رجعت للتحميل،
  // شاشة القفل كانت بتتفك وتتعمل من جديد، وكل نسخة بتطلب بصمة.
  if (locked && !lockState.settled && !webRoot) {
    return <BiometricLock onOpen={() => setLocked(false)} />;
  }

  // الشاشة اللي تحت شاشة البداية. كل الفروع بتحط ناتجها في متغير واحد، وشاشة
  // البداية بتترسم في مكان واحد بس بعديهم، عشان أي تغيير في الحالة (التحميل،
  // أول مرة، غيرهم) ما يعيدش تركيبها. إعادة التركيب كانت بتخلي الصوت يبدأ من
  // الأول كل مرة والأنيميشن يرجع لنقطة الصفر، فيبقى اللوجو ثابت في عين اللي
  // بيفتح التطبيق.
  let body = (
    <View style={styles.splash}>
      <ActivityIndicator />
    </View>
  );

  if (webRoot) {
    // الشاشة اللي في الـHTML لازم تتنحّى، وإلا غطّت الصفحة.
    onWebFirstPaint();
    body = (
      <SafeAreaProvider>
        <DownloadPage />
      </SafeAreaProvider>
    );
  } else if (!(loading || (session && !checkedLock))) {
    // على الويب: شاشة الفتح اللي في الـ HTML بتفضل مغطّية لحد اللحظة دي، عشان
    // اللي بيفتح التطبيق يشوف علامة زيو دليفري بتلف، مش صفحة نصها مرسوم.
    onWebFirstPaint();

    // شاشة الأذونات: أول ما التطبيق يتفتح بعد التنزيل، وقبل أي شاشة تانية.
    // مش بتقفل الطريق: لو رفض كل حاجة بيكممّل ويستخدم التطبيق عادي.
    if (firstRunDone === false) {
      body = <FirstRunPermissions onDone={() => setFirstRunDone(true)} />;
    } else {
      // EXPO_PUBLIC_SAFE_AREA_TEST بيحط إنستس صناعي عشان نتأكد من الشكل على موبايل بنتش،
      // ومش بيتفعّل في أي بيلد حقيقي لأنه مش متعرّف.
      const forced = process.env.EXPO_PUBLIC_SAFE_AREA_TEST === '1'
        ? { frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }
        : undefined;
      body = (
        <SafeAreaProvider initialMetrics={forced}>
          <Stack screenOptions={{ headerShown: false }} />
        </SafeAreaProvider>
      );
    }
  }

  return (
    <>
      {body}
      {!introDone ? <SplashIntro onDone={() => setIntroDone(true)} /> : null}
    </>
  );
}

/**
 * أي خطأ في أي شاشة بيطلع هنا: جملة عربية وزرار "جرّب تاني".
 * قبل كده كان الخطأ بيسيب شاشة بيضا، والشخص ما يعرفش يعمل إيه،
 * وإحنا ما نعرفش إيه اللي حصل.
 */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  // الرسالة التقنية بتتسجل في تقرير الأخطاء بدل ما تتعرض على الشاشة.
  useEffect(() => {
    const detail = String(error?.message ?? '').slice(0, 300);
    noteAction(`crash: ${detail.slice(0, 160)}`);
    reportError({
      message: detail,
      stack: error?.stack ?? null,
      screen: currentScreenPath() ?? 'error-boundary',
      note: 'crash caught by the boundary',
      source: 'auto',
    }).catch(() => undefined);
  }, [error]);
  return (
    <View style={styles.crash}>
      <Text style={styles.crashTitle}>حصلت مشكلة والشاشة ما فتحتش</Text>
      <Text style={styles.crashBody}>جرّب تاني. لو فضلت، اقفل التطبيق وافتحه من جديد، أو كلّمنا من صفحة المساعدة.</Text>
      {/* التفاصيل التقنية بتروح للسجل اللي إحنا بنقراه، مش للشخص اللي بيستخدم التطبيق. */}
      <TouchableOpacity style={styles.lockButton} onPress={() => { retry(); }}>
        <Text style={styles.lockButtonText}>جرّب تاني</Text>
      </TouchableOpacity>
    </View>
  );
}

// لازم في نطاق الموديول: إشعار والتطبيق مقفول مفيش حاجة بتلقطه غير الـtask ده.
installBackgroundReceiptHandler();

export default function RootLayout() {
  // الخط ما بيوقفش الشاشة أبداً. الأول كان بيحجز الشاشة فاضية لحد ما ينزل،
  // وعلى خط بطيء الشخص يقعد يشوف بلانك وهو فاكر إن التطبيق وقع. بنرسم بخط
  // النظام فوراً، وأول ما الخط يوصل بنعيد الرسم فيتبدّل لوحده.
  // الحالة نفسها مش محتاجة تتقرا: تغييرها هو اللي بيعيد الرسم فيتبدّل الخط.
  const [, setFontLanded] = useState(false);
  // شريط تحديث التطبيق للعميل والمندوب. على شاشة مكتب المراجعة كان بيطلع
  // فوق اللوحة كل مرة ينزل تحديث، واللي قاعد على المكتب مش بيحدّث تطبيق.
  const desk = usePathname().startsWith('/ops') || usePathname().startsWith('/admin');
  useEffect(() => {
    let on = true;
    loadFonts().finally(() => {
      if (on) setFontLanded(true);
    });
    return () => {
      on = false;
    };
  }, []);
  return (
    <I18nProvider>
      <AuthProvider>
        <BasketProvider>
          <StatusBar style="dark" />
          {desk ? null : <UpdateBanner />}
          <RootNavigator />
        </BasketProvider>
      </AuthProvider>
    </I18nProvider>
  );
}

const styles = StyleSheet.create({
  // شاشة الكراش وشاشة القفل كانوا أبيض ناصع، وزرار بزاوية ١٢، ولينك رمادي
  // الرمادي اللي كان مكتوب هنا مش في البالِت. التطبيق كله كريمي، والاتنين دول أول حاجة حد يشوفها.
  crash: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 28, backgroundColor: color.bg },
  crashTitle: { ...type.h2, color: color.ink, textAlign: 'center' },
  crashBody: { ...type.body, color: color.ink2, textAlign: 'center' },
  crashCode: { ...type.caption, color: color.faint, textAlign: 'center' },
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: color.bg },
  lock: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32, backgroundColor: color.bg },
  lockBrand: { ...type.display, color: color.ink },
  lockBody: { ...type.body, color: color.ink2 },
  buildLine: { ...type.caption, color: color.faint, textAlign: 'center' },
  lockError: { ...type.small, color: color.danger },
  lockButton: {
    marginTop: 8,
    backgroundColor: color.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: 40,
  },
  lockButtonText: { ...type.bodyStrong, color: color.white },
  lockLink: { ...type.small, color: color.primary, textDecorationLine: 'underline' },
});
