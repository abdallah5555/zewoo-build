import { useCallback, useEffect, useRef, useState } from 'react';
import { BiometricSetting } from '../../src/components/BiometricSetting';
import { RoleTabs } from '../../src/components/RoleTabs';
import { NudgeCard } from '../../src/components/NudgeCard';
import { displayAccount } from '../../src/lib/phone';
import { supportWhatsappLink } from '../../src/lib/whatsapp';
import { reportHandled } from '../../src/lib/errorReport';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import * as Location from 'expo-location';

import { CourierLocationTracker } from '../../src/components/CourierLocationTracker';
import { askLocation } from '../../src/lib/location';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, Divider, Empty, Field, H1, H2, IconTile, ListRow, Loading, Note, P, Row, Screen, SectionTitle, Tap } from '../../src/components/ui';
import { HelpLink } from '../../src/components/HelpLink';
import { DocumentList, ReviewStatus, VehiclePicker } from '../../src/components/Onboarding';
import { useAuth } from '../../src/lib/auth';
import {
  basketFeed,
  courierDay,
  courierWallet,
  myActiveBaskets,
  closedOrderBrief,
  recentClosedOrder,
  mySavedRoute,
  orderCountWord,
  planReasons,
  registerCourier,
  saveMyRoute,
  setAvailability,
  setCourierLocation,
  suggestOrder,
  type CourierBasket,
  type CourierDay,
  type CourierWallet,
} from '../../src/lib/courier';
import { dayTime, egp, km, kmFromCourier, orderCode } from '../../src/lib/format';
import { distanceNote, hasDistance, sortCourierFeed } from '../../src/lib/courierFeed';
import { DeleteAccount } from '../../src/components/DeleteAccount';
import { RatingsAboutMe } from '../../src/components/RatingsAboutMe';
import { watchChanges } from '../../src/lib/realtime';
import { useI18n } from '../../src/lib/i18n';
import { Text } from '../../src/components/Text';
import { color, money, radius, shadow, space, type as T } from '../../src/design/tokens';
import { Icon } from '../../src/components/Icon';
import { NO_CASH_LIMIT_CENTS } from '../../src/lib/zone';
import { bpsPercent, myFleet, type MyFleet } from '../../src/lib/fleet';
import { readableDbError } from '../../src/lib/messages';
import {
  docLabel,
  myCourierDetails,
  myReviewState,
  plateLooksOdd,
  saveCourierDetails,
  setVehicleType,
  type ReviewState,
} from '../../src/lib/review';
import { dismissLostNotice, isLostNoticeDismissed } from '../../src/lib/lostNotice';
import { cancelReasonArabic, courierOrderWord, type Order } from '../../src/lib/orders';

/** قناة السلات: واحدة لكل جلسة، والنداء بيتبدّل من غير ما نعيد الاشتراك. */
let feedChannel: (() => void) | null = null;
let feedHandler: (() => void) | null = null;

export default function CourierHome() {
  const { session, profile, signOut } = useAuth();
  const router = useRouter();
  const { t, text, row: dirRow, ltr, status, count } = useI18n();
  const [wallet, setWallet] = useState<CourierWallet | null>(null);
  const [day, setDay] = useState<CourierDay | null>(null);
  const [feed, setFeed] = useState<CourierBasket[]>([]);
  const [sort, setSort] = useState<'near' | 'high' | 'cash'>('near');
  const [locBusy, setLocBusy] = useState(false);
  const [active, setActive] = useState<Order[]>([]);
  // ترتيب الأوردرات: المقترح من التطبيق، والمحفوظ لو المندوب رتّب بإيده،
  // وهل وافق على الخطة. مفيش نداء زيادة وقت الفتح: الترتيب بيتحسب من
  // الأوردرات اللي محمّلة أصلًا، والترتيب المحفوظ بييجي بعد أول رسم.
  const [savedRoute, setSavedRoute] = useState<string[]>([]);
  // مفيش حالة «وافقت على الترتيب»: الموافقة هي دوسة الاستلام نفسها. العلم ده
  // بس بيمنع إعادة حفظ الترتيب في كل رسم قبل ما الحفظ يوصل.
  const routeSaved = useRef(false);
  const [loading, setLoading] = useState(true);
  const activeRef = useRef<Order[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [vehicle, setVehicle] = useState('motorcycle');
  const [vehicleModel, setVehicleModelState] = useState('');
  const [plate, setPlate] = useState('');
  const [plateSupported, setPlateSupported] = useState(false);
  const [fleet, setFleet] = useState<MyFleet | null>(null);
  // الأوردر اللي كان في إيده واتقفل: بنقوله بدل ما يختفي من الشاشة في سكوت.
  const [lost, setLost] = useState<{ id: string; code: string; line: string; earningCents: number; at: string | null } | null>(null);
  const dismissedLost = useRef<string | null>(null);
  // آخر حاجة اتحفظت من بيانات الموتوسيكل. الحفظ كان على فقد التركيز بس،
  // فمندوب كتب اللوحة الأول (أو قفل الشاشة على طول) كان بيضيّع الاتنين:
  // السيرفر بيرفض الحفظ كله لو نوع الموتوسيكل فاضي.
  const savedDetails = useRef<string>('');

  const load = useCallback(async () => {
    try {
      setError(null);
      // سقف لكل نداء: أي طلب ما بيرجعش ما يسيبش الشاشة على «بنحممّل الخط…» للأبد.
      const cut = <T,>(work: Promise<T>, step: string) =>
        Promise.race([
          work,
          new Promise<T>((_, reject) => setTimeout(() => reject(new Error('SLOW:' + step)), 12000)),
        ]);
      // تسجيل المندوب مش شرط لفتح الشاشة: لو اتأخر أو فشل، الشاشة تفتح ببياناتها.
      registerCourier().catch(() => undefined);
      // الأوردر اللي في إيده أهم من أي حاجة تانية على الشاشة: بيتحمّل الأول،
      // وكل نداء تحته بيسقط لوحده. قبل كده كان سطر السلات المستنية قبلُه من
      // غير .catch، فأي فشل أو تأخير فيه كان بيقفل الدالة قبل ما «شغلك الحالي»
      // يتحمّل خالص — يعني مندوب شايل أوردر يفتح الشاشة يلاقيها فاضية.
      const nextActive = session?.user.id ? await cut(myActiveBaskets(session.user.id), 'شغلك الحالي').catch(() => []) : [];
      setWallet(await cut(courierWallet(), 'المحفظة').catch(() => null));
      setDay(await cut(courierDay(), 'يوم المندوب').catch(() => null));
      setFeed(await cut(basketFeed(), 'السلات المستنية').catch(() => []));
      // السؤال للسيرفر الأول: لو الأوردر اتلغى والتليفون كان مقفول، لازم يلاقي
      // الكارت مستنيه لما يفتح. لو السيرفر مش بيرجّع حاجة (RLS بتخفي الأوردر
      // الملغي عن المندوب)، بنقارن باللي كان في إيده في نفس الجلسة.
      if (session?.user.id) {
        const recent = await recentClosedOrder().catch(() => null);
        if (recent && dismissedLost.current !== recent.id && !(await isLostNoticeDismissed(recent.id))) {
          setLost({
            id: recent.id,
            code: recent.code,
            line: cancelReasonArabic(recent.cancel_reason, 'محدش من المندوبين خد الأوردر في الوقت.') ?? 'الأوردر اتلغى.',
            earningCents: Number(recent.earning_cents ?? 0),
            at: recent.updated_at ?? null,
          });
        } else {
          const before = activeRef.current;
          const nowIds = new Set(nextActive.map((order) => order.id));
          const gone = before.find((order) => !nowIds.has(order.id));
          if (gone && dismissedLost.current !== gone.id && !(await isLostNoticeDismissed(gone.id))) {
            const brief = await closedOrderBrief(gone.id).catch(() => null);
            if (brief && (brief.status === 'cancelled' || brief.status === 'failed')) {
              setLost({
                id: brief.id,
                code: brief.code,
                line: cancelReasonArabic(brief.cancel_reason, 'محدش من المندوبين خد الأوردر في الوقت.') ?? 'الأوردر اتلغى.',
                earningCents: 0,
                at: (brief as { updated_at?: string }).updated_at ?? null,
              });
            }
          }
        }
      }
      activeRef.current = nextActive;
      setActive(nextActive);
      setReview(await cut(myReviewState(), 'المراجعة'));
      setFleet(await cut(myFleet(), 'الفليت').catch(() => null));
      // ترتيبه المحفوظ: مش على المسار الحرج، وفشله مش بيوقف الشاشة.
      mySavedRoute()
        .then((ids) => setSavedRoute(ids))
        .catch(() => undefined);
      if (session?.user.id) {
        const details = await myCourierDetails();
        if (details.vehicle_type) setVehicle(details.vehicle_type);
        if (details.vehicle_model) setVehicleModelState(details.vehicle_model);
        if (details.plate_number) setPlate(details.plate_number);
        setPlateSupported(details.plate_supported);
      }
    } catch (caught) {
      const message = (caught as Error).message;
      reportHandled('courier home load', caught);
      setError(
        message.startsWith('SLOW:')
          ? `الشاشة اتأخرت في ${message.slice(5)}. جرّب تاني.`
          : readableDbError(message),
      );
    } finally {
      setLoading(false);
    }
  }, [session?.user.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // A new basket shows up on its own. Two signals: the courier-feed broadcast,
  // which the database sends when an order becomes ready (a courier cannot see
  // other people's order rows, so row events never reach him), and row changes
  // on his own baskets.
  // حفظ بيانات الموتوسيكل بعد ما الكتابة تهدى: نداء واحد بيبعت النوع
  // والموديل واللوحة مع بعض. لو النوع فاضي بنقول للمندوب بجملة عربية بدل
  // ما السيرفر يرفض كل حاجة ويرجّع كود.
  useEffect(() => {
    if (vehicle !== 'motorcycle') return;
    const model = vehicleModel.trim();
    if (!model) return;
    const key = `${model}|${plate.trim()}`;
    if (key === savedDetails.current) return;
    const timer = setTimeout(() => {
      saveCourierDetails(vehicle, model, plate, plateSupported)
        .then(() => {
          savedDetails.current = key;
        })
        .catch((caught) => setError(readableDbError((caught as Error).message)));
    }, 900);
    return () => clearTimeout(timer);
  }, [vehicle, vehicleModel, plate, plateSupported]);

  useEffect(() => {
    // قناة واحدة للأسطول في الجلسة كلها. قبل كده كان كل تركيب للشاشة بيعمل
    // قناة بنفس الاسم، و supabase بيرجّع القناة الموجودة لو الاسم متكرر، فأي
    // .on بعد .subscribe بيرمي استثناء ويقفل الشاشة كلها — يعني المندوب ما
    // يقدرش يفتح السلات أصلاً. النداء بقى من مرجع، فمفيش إعادة اشتراك.
    feedHandler = () => load();
    if (!feedChannel) {
      feedChannel = watchChanges(
        'courier-feed',
        [
          { table: 'orders', broadcastEvent: 'basket_changed' },
          { table: 'orders' },
          { table: 'order_shops' },
        ],
        () => feedHandler?.(),
        { broadcastSelf: false },
      );
    }
    return () => {
      feedHandler = null;
    };
  }, [load]);

  async function toggleOnline() {
    if (!wallet) return;
    setBusy('online');
    setError(null);
    try {
      const goingOnline = !wallet.is_available;
      if (goingOnline) {
        const answer = await askLocation('courier');
        if (answer !== 'granted') {
          setError(
            answer === 'blocked'
              ? 'الموقع مقفول من إعدادات الجهاز. افتحه للتطبيق عشان المحل والعميل يشوفوك.'
              : 'من غير الموقع المحل والعميل مش هيشوفوك على الخريطة. تقدر تسمح في أي وقت.',
          );
        }
        const position = await Location.getCurrentPositionAsync({}).catch(() => null);
        if (position) {
          await setCourierLocation(position.coords.latitude, position.coords.longitude).catch(() => {});
        }
      }
      await setAvailability(goingOnline);
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  // نفس قاعدة المحل: المندوب ما بيترماش على المعالج. شاشته بتفضل شاشته،
  // واللي ناقصه بيتكتب فيها (ReviewStatus تحت). التحويل كان بيخلي المندوب
  // اللي فتح التطبيق يلاقي نفسه قدام فورم بدل شغله، ومش عارف هو فين.

  const online = wallet?.is_available === true;
  const suspended = wallet?.is_suspended === true;


  // ── ترتيب الأوردرات ────────────────────────────────────────────────────
  // الأقدم الأول (الأكل ما يبردش)، والتعادل بالأقرب. لو المندوب رتّب بإيده،
  // ترتيبه هو اللي بيمشي — من غير جدال ومن غير رجوع لترتيب التطبيق.
  const suggested = suggestOrder(active);
  const plan = suggestOrder(active, savedRoute);
  // الأسباب بتتحسب من الترتيب المقترح، فما بتكدبش لو المندوب غيّر الترتيب.
  const reasons = planReasons(suggested);
  // الترتيب بقى ماشي لما يبقى في إيده أوردر فعلًا (الاستلام = الموافقة) أو لما
  // يكون هو رتّب بإيده. قبل كده الشاشة بتعرض كل اللي متعيّن له عشان يشوفه.
  const pickedOne = active.some((order) => order.status === 'picking_up' || order.status === 'delivering');
  const planInEffect = savedRoute.length > 0 || pickedOne;
  // بعد ما الترتيب يمشي: أوردر واحد بس ظاهر، واللي بعده يبان لما يخلص.
  const visibleOrders = planInEffect && plan.length > 1 ? plan.slice(0, 1) : plan;

  // الموافقة على الترتيب = دوسة الاستلام نفسها. أول ما يبقى الأكل في إيده،
  // الترتيب اللي شايفه بيتحفظ — من غير شاشة ولا دوسة زيادة على الموتوسيكل.
  useEffect(() => {
    if (routeSaved.current || savedRoute.length > 0 || !pickedOne || plan.length < 2) return;
    routeSaved.current = true;
    saveMyRoute(plan.map((order) => order.id)).catch(() => {
      routeSaved.current = false;
    });
  }, [pickedOne, plan, savedRoute.length]);

  if (loading) return <Loading label={t('loadingRoute')} />;
  const moveOrder = (id: string, delta: number) => {
    const ids = plan.map((order) => order.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setSavedRoute(next);
    saveMyRoute(next).catch(() => undefined);
  };

  // زرار «فعّل الموقع» اللي تحت سطر «السلات مش مرتّبة بالمسافة»: بيطلب الإذن
  // من جديد، ولو اتسمح بيسجّل الموقع ويعيد تحميل القايمة فترجع تترتب بالأقرب.
  async function enableLocation() {
    if (locBusy) return;
    setLocBusy(true);
    setError(null);
    try {
      const answer = await askLocation('courier');
      if (answer !== 'granted') {
        setError(
          answer === 'blocked'
            ? 'الموقع مقفول من إعدادات الجهاز. افتحه للتطبيق عشان المحل والعميل يشوفوك والسلات تترتب بالأقرب.'
            : 'من غير الموقع السلات بتترتب بالأحدث مش بالأقرب. تقدر تسمح في أي وقت.',
        );
        return;
      }
      const position = await Location.getCurrentPositionAsync({}).catch(() => null);
      if (position) {
        await setCourierLocation(position.coords.latitude, position.coords.longitude).catch(() => {});
      }
      await load();
    } finally {
      setLocBusy(false);
    }
  }

  if (review && !review.can_work) {

  return (
      <Screen>
        <H1 style={text}>{t('courierTitle')}</H1>
        <P muted>{displayAccount(session?.user.email)}</P>
      {profile?.also_customer ? (
        <Btn label="روح لواجهة العميل" kind="ghost" small onPress={() => router.replace('/customer' as any)} />
      ) : null}
        {error ? <Note tone="danger">{error}</Note> : null}
        <ReviewStatus state={review} role="courier" vehicle={vehicle} />
      {/* السبب بالاسم. قبل كده المندوب اللي مستنداته كاملة وواخد موافقة كان
          بيشوف شاشة المستندات وبس، فما كانش يعرف إن الواقف هو الرقم ولا إيه
          اللي يعمله. */}
      {(review as any)?.blocked_reason === 'number_not_confirmed' ? (
        <Card>
          <H2 style={text}>رقمك محتاج تأكيد</H2>
          <P muted style={text}>
            مستنداتك كاملة وحسابك متوافق عليه. الفاضل إن الإدارة تأكد رقمك، وده بيحصل بعد ما حد من الفريق
            يتكلم معاك. مش محتاج تعمل حاجة تانية.
          </P>
          <Btn
            label="كلّمنا على واتساب"
            kind="ghost"
            onPress={() => Linking.openURL(supportWhatsappLink('عايز أأكد رقمي على زيو دليفري'))}
          />
        </Card>
      ) : null}
      {/* ناقص إيه بالظبط؟ نفس الدالة اللي البوابة وبلوك الإدارة بيقروا منها
          (my_missing_documents)، عشان الراجل ما يقعدش مستني من غير ما يعرف
          هو مستني إيه. */}
      {review && (review.missing_documents ?? []).length > 0 ? (
        <Note tone="warn">
          {`ناقص: ${(review.missing_documents ?? []).map((kind) => docLabel(kind, true)).join(' و')}.`}
        </Note>
      ) : null}
        <VehiclePicker
          value={vehicle}
          onChange={async (id) => {
            setVehicle(id);
            try {
              await setVehicleType(id);
            } catch (caught) {
              setError(readableDbError((caught as Error).message));
            }
          }}
        />
        {vehicle === 'motorcycle' ? (
          <Card>
            <Field
              label={t('vehicleModel')}
              placeholder={t('vehicleModelHint')}
              value={vehicleModel}
              onChangeText={setVehicleModelState}
              onEndEditing={() => {
                saveCourierDetails(vehicle, vehicleModel, plate, plateSupported).catch((caught) =>
                  setError(readableDbError((caught as Error).message)),
                );
              }}
            />
            {plateSupported ? (
              <>
                <Field
                  label={t('plateLabel')}
                  placeholder={t('plateHint')}
                  value={plate}
                  onChangeText={setPlate}
                  onEndEditing={() => {
                    saveCourierDetails(vehicle, vehicleModel, plate, plateSupported).catch((caught) =>
                      setError(readableDbError((caught as Error).message)),
                    );
                  }}
                />
                {plateLooksOdd(plate) ? (
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 20 }}>{t('plateLooksOdd')}</Text>
                ) : null}
              </>
            ) : null}
          </Card>
        ) : null}
        <DocumentList role="courier" vehicle={vehicle} state={review} onChanged={load} />
        <Btn label={t('refresh')} kind="ghost" small onPress={load} />
        <Btn label="المساعدة" kind="ghost" onPress={() => router.push('/help' as any)} />
      <DeleteAccount />
      <BiometricSetting />
      <Btn label={t('signOut')} kind="ghost" onPress={() => signOut()} />
      </Screen>
    );
  }

  // المسافة بتتحسب على السيرفر من آخر موقع اتسجل للمندوب. مفيش موقع = مفيش
  // مسافة، والقايمة بترجع «الأحدث الأول» مع سطر بيقول الحقيقة بدل ما توعد
  // بترتيب مش موجود.
  const distanceKnown = hasDistance(feed);
  const shownFeed = sortCourierFeed(
    sort === 'cash' ? feed.filter((basket) => basket.payment_mode === 'cash') : feed,
    sort,
    distanceKnown,
  );

  return (
    <Screen
      footer={<RoleTabs role="courier" active="orders" />}
      header={
        <View style={styles.top}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(profile?.full_name?.trim() || 'م').slice(0, 1)}</Text>
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[styles.name, text]} numberOfLines={1}>
              {profile?.full_name?.trim() || displayAccount(session?.user.email)}
            </Text>
            <View style={[dirRow, { alignItems: 'center', gap: 6 }]}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: suspended ? color.danger : online ? color.success : color.faint },
                ]}
              />
              <Text style={[styles.state, text]}>
                {suspended ? 'موقوف' : online ? t('online') : t('offline')}
              </Text>
            </View>
          </View>
          {profile?.also_customer ? (
            <Tap onPress={() => router.replace('/customer' as never)}>
              <View style={styles.smallBtn}>
                <Icon name="user" size={18} color={color.ink} />
              </View>
            </Tap>
          ) : null}
        </View>
      }>
      {error ? <Note tone="danger">{error}</Note> : null}

      {suspended ? (
        <Note tone="danger">
          حسابك موقوف، مش هتستلم أوردرات لحد ما الإدارة ترجّعه.
          {wallet?.suspended_reason ? ` السبب: ${wallet.suspended_reason}` : ''}
        </Note>
      ) : null}

      <Card style={{ gap: space.md }}>
        <View style={[dirRow, { alignItems: 'center', gap: space.md }]}>
          <IconTile name="scooter" size={46} tone={online ? 'success' : 'neutral'} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.cardTitle, text]}>{online ? t('takingBaskets') : t('notTakingBaskets')}</Text>
            <Text style={[styles.cardNote, text]}>{online ? t('onlineNote') : t('offlineNote')}</Text>
          </View>
        </View>
        <Btn
          full
          label={suspended ? 'الإدارة وقفتك' : online ? t('goOffline') : t('goOnline')}
          kind={online ? 'secondary' : 'primary'}
          busy={busy === 'online'}
          disabled={suspended}
          onPress={toggleOnline}
        />
      </Card>

      {!day && wallet ? (
        <Note tone="warn">{'مش قادر أجيب أرقام النهاردة — الأرقام تحت مش كاملة.'}</Note>
      ) : null}
      {wallet ? (
        <View style={[styles.stats, dirRow]}>
          {/* العدّاد ليه وحدة مكتوبة ووزن مختلف: من غير كلمة «مشوار» جنبه،
              القارئ بيشوف رقم جنب رقمين بالجنيه ويفتكرهم فلوس. */}
          <View style={styles.statBox}>
            <Text style={styles.statValue}>
              {day ? day.trips_count : '—'}
              <Text style={styles.statUnit}> {t('tripWord')}</Text>
            </Text>
            {/* «٠ مشوار» جنب «فيه ١ أوردر مستني» كانا بيقروا كأنهم نفس الحقيقة.
                الرقم ده مشاوير خلصت النهاردة، واللي في إيده بيتقال فوق قايمة
                «معاك» بنص صريح. */}
            <Text style={[styles.statLabel, text]}>مكتمل النهاردة</Text>
          </View>
          <View style={styles.statBox}>
            {/* نفس رقم «أرباح النهاردة» في شاشة أرباحي، من نفس الدالة
                (courier_day). قبل كده كان earning_open_cents من courier_wallet،
                ومعناها «اتكسب ولسه ما اتصرفش»، فكانت بتقرا صفر جنب ٥١ جنيه في
                نفس اللحظة. مصدر واحد لأرقام النهاردة. */}
            <Text style={[styles.statValue, { color: money.owed }]}>{day ? egp(day.earning_cents) : '—'}</Text>
            <Text style={[styles.statLabel, text]}>أرباح النهاردة</Text>
          </View>
          {/* الكاش مايتعرضش كرقم بإشارة: المندوب مش عارف يعني إيه سالب.
              رقم واحد من غير إشارة، وجملة تقول الفلوس رايحة في أي اتجاه. */}
          <View style={styles.statBox}>
            <Text style={[styles.statValue, { color: money.owed }]}>{egp(Math.abs(wallet.cash_in_hand_cents))}</Text>
            <Text style={[styles.statLabel, text]}>
              {wallet.cash_in_hand_cents > 0
                ? t('cashPlatformOwes')
                : wallet.cash_in_hand_cents < 0
                  ? t('cashOwedToPlatform')
                  : t('cashClear')}
            </Text>
          </View>
        </View>
      ) : null}
      {wallet ? <HelpLink slug="courier-cash-shops" text="الكاش اللي في إيدي بيتحسب إزاي؟" /> : null}

      {fleet && fleet.in_fleet ? (
        <Card style={{ gap: space.md }}>
          <View style={[dirRow, { alignItems: 'center', gap: space.md }]}>
            <IconTile name="scooter" size={42} tone="neutral" />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.cardTitle, text]} numberOfLines={1}>
                {fleet.fleet_name ?? 'أسطول'}
              </Text>
              <Text style={[styles.cardNote, text]} numberOfLines={1}>
                {fleet.captain_name ? `الكابتن ${fleet.captain_name}` : 'أسطول خاص بالكابتن'}
              </Text>
            </View>
            <Badge label={bpsPercent(fleet.commission_bps)} tone="chip" />
          </View>
          <Divider />
          <View style={{ gap: space.sm }}>
            <View style={[dirRow, { justifyContent: 'space-between' }]}>
              <Text style={[styles.cardNote, text]}>أوردرات الشهر</Text>
              <Text style={[styles.cardTitle, { fontSize: 15 }]}>{fleet.month_orders}</Text>
            </View>
            <View style={[dirRow, { justifyContent: 'space-between' }]}>
              <Text style={[styles.cardNote, text]}>اللي كسبته</Text>
              <Text style={[styles.cardTitle, { fontSize: 15, color: money.neutral }]}>{egp(fleet.month_gross_cents)}</Text>
            </View>
            <View style={[dirRow, { justifyContent: 'space-between' }]}>
              {/* نصيب الكابتن معروض للحساب بس. مفيش خصم بيحصل فعلاً، فسطر
                  «الصافي ليك» كان بيوعد برقم النظام مش بيديه. */}
              <Text style={[styles.cardNote, text]}>نصيب الكابتن (لسه مش متخصوم)</Text>
              <Text style={[styles.cardTitle, { fontSize: 15, color: money.owed }]}>{egp(fleet.month_captain_cut_cents)}</Text>
            </View>
            <Text style={[styles.cardNote, text, { marginTop: 4 }]}>
              اللي بتقبضه دلوقتي هو اللي كسبته كامل. نصيب الكابتن بيتحسب للحساب بس، ومفيش حاجة بتتخصم منك لحد ما الخصم يشتغل.
            </Text>
          </View>
        </Card>
      ) : null}

      <CourierLocationTracker online={online} />
      <Btn
        kind="ghost"
        small
        label={t('keepAliveTitle')}
        onPress={() => router.push('/keep-alive' as never)}
      />

      <NudgeCard role="courier" />

      <SectionTitle
        action={
          <Tap onPress={load} accessibilityLabel={t('refresh')}>
            <View style={styles.smallBtn}>
              <Icon name="refresh" size={17} color={color.ink} />
            </View>
          </Tap>
        }>
        {active.length > 0 ? `${t('stopsOnRoad')} · معاك ${active.length}` : t('stopsOnRoad')}
      </SectionTitle>

      {/* أوردر كان في إيده واتقفل: كارت بيقول إيه اللي حصل، بدل ما يختفي في سكوت
          وهو ممكن يكون رايح المحل خلاص. */}
      {lost ? (
        <Card>
          <Note tone={lost.earningCents > 0 ? 'warn' : 'danger'}>
            {lost.earningCents > 0
              ? `أوردر ${orderCode(lost.code)} اتلغى وهو معاك، وأجرة المشوار هتتسجل لك (${egp(lost.earningCents)}). ${lost.line}`
              : `أوردر ${orderCode(lost.code)} اتلغى وهو معاك: ${lost.line} مش محتاج تعمل حاجة، وإنت حر تاخد غيره.`}
          </Note>
          {lost.at ? (
            <P muted style={text}>{`اتقفل: ${new Date(lost.at).toLocaleString('ar-EG', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`}</P>
          ) : null}
          <Btn
            label="تمام"
            kind="secondary"
            small
            onPress={() => {
              dismissedLost.current = lost.id;
              void dismissLostNotice(lost.id);
              setLost(null);
            }}
          />
        </Card>
      ) : null}
      {/* ترتيب المشوار: التطبيق يقترح، والمندوب يغيّره بإيده. الموافقة هي
          دوسة الاستلام في الأوردر — مفيش دوسة زيادة هنا. */}
      {plan.length > 1 && !planInEffect ? (
        <Card>
          <H2 style={text}>{`ترتيب المشوار · ${plan.length} ${orderCountWord(plan.length)}`}</H2>
          <P muted style={text}>
            الأقدم الأول عشان الأكل ما يبردش. تقدر تغيّر الترتيب لو شايف أحسن — الترتيب ده بيمشي أول ما تستلم.
          </P>
          {/* سطر واحد للأوردر: الكود والسبب والمسافة، وزرارين صغيرين جنبه —
              مش تحته. الكارت كان طويل والفراغ فيه أكتر من الكلام. */}
          {plan.map((order) => {
            const why = reasons.get(order.id);
            const line = [
              `\u2066#${order.code}\u2069`,
              why,
              kmFromCourier(order.km_from_courier),
            ].filter(Boolean).join(' · ');
            return (
            <View key={order.id} style={[dirRow, { alignItems: 'center', gap: 8, paddingVertical: 3 }]}>
              <Text style={[{ flex: 1, fontSize: 13.5, fontWeight: '700' }, text]} numberOfLines={1}>
                {line}
              </Text>
              <Tap onPress={() => moveOrder(order.id, -1)} accessibilityLabel="قدّم">
                <View style={{ width: 28, height: 28, borderRadius: 9, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: color.muted }}>▲</Text>
                </View>
              </Tap>
              <Tap onPress={() => moveOrder(order.id, 1)} accessibilityLabel="أخّر">
                <View style={{ width: 28, height: 28, borderRadius: 9, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: color.muted }}>▼</Text>
                </View>
              </Tap>
            </View>
            );
          })}
          <P muted style={text}>الترتيب بيتحفظ أول ما تستلم أول أوردر.</P>
        </Card>
      ) : null}
      {planInEffect && plan.length > 1 ? (
        <P muted style={text}>{`معاك ${plan.length - 1} كمان بعد ده.`}</P>
      ) : null}
      {active.length === 0 ? (
        <>
          <Empty icon="orders" title={t('nothingAssigned')} />
          <HelpLink slug="courier-no-orders" text="مش لاقي سلات؟" />
        </>
      ) : null}
      {active.length === 0 ? null : (
        visibleOrders.map((order) => (
          <Tap key={order.id} onPress={() => router.push(`/basket/${order.id}`)}>
            <View style={styles.orderCard}>
              <View style={[dirRow, { alignItems: 'center', justifyContent: 'space-between', gap: space.md }]}>
                <Text style={[styles.code, ltr]}>#{order.code}</Text>
                <Badge label={courierOrderWord(order.status)} tone="warn" />
              </View>
              <Text style={[styles.meta, text]}>
                {count('shops', order.shops_count)} · {t('forYou', { amount: egp(order.delivery_fee_cents) })}
              </Text>
              <View style={[dirRow, { alignItems: 'center', gap: 6 }]}>
                <Icon name="pin" size={14} color={color.faint} />
                <Text style={[styles.addr, text]} numberOfLines={1}>
                  {order.delivery_address_text}
                </Text>
              </View>
              {/* كل أوردر في إيده ليه شريط خطواته، مش أول واحد بس. */}
              <View style={[dirRow, { alignItems: 'center', marginTop: space.sm }]}>
                {[
                  { key: 'picked', label: 'استلمت', on: ['picking_up', 'delivering', 'delivered'].includes(order.status) },
                  { key: 'road', label: 'في الطريق', on: ['delivering', 'delivered'].includes(order.status) },
                  { key: 'done', label: 'سلّمت', on: order.status === 'delivered' },
                ].map((step) => (
                  <View key={step.key} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                    <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: step.on ? color.success : color.lineStrong }} />
                    <Text style={[T.caption, { color: step.on ? color.success : color.faint, letterSpacing: 0 }]}>{step.label}</Text>
                  </View>
                ))}
              </View>
              <Text style={[T.caption, { color: color.primary, fontWeight: '700', letterSpacing: 0, marginTop: 6 }]}>
                {'افتح الأوردر ده · المحل والعنوان والكاش'}
              </Text>
            </View>
          </Tap>
        ))
      )}

      <SectionTitle>{t('waitingForCourier')}</SectionTitle>
      <View style={[dirRow, { gap: 6 }]}>
        {([
          ['near', 'قريب'],
          ['high', 'الأعلى'],
          ['cash', 'كاش'],
        ] as const).map(([key, label]) => (
          <Btn key={key} label={label} small kind={sort === key ? 'primary' : 'ghost'} onPress={() => setSort(key)} />
        ))}
      </View>
      {online && !distanceKnown ? (
        <>
          <Note tone="warn">{distanceNote(distanceKnown)}</Note>
          <Btn label="فعّل الموقع" kind="ghost" small busy={locBusy} onPress={enableLocation} />
        </>
      ) : null}
      {!online ? (
        <Empty icon="scooter" title={t('goOnlineToSee')} />
      ) : shownFeed.length === 0 ? (
        // فاضي يعني فاضي فعلاً: القايمة مش متفلترة على موقعك، الموقع بس بيرتب بالمسافة.
        <Empty icon="clock" title={t('noBasketsWaiting')} body={t('noBasketsWaitingWhy')} />
      ) : (
        shownFeed.map((basket) => (
          <Tap key={basket.order_id} onPress={() => router.push(`/basket/${basket.order_id}`)}>
            <View style={styles.orderCard}>
              <View style={[dirRow, { alignItems: 'center', justifyContent: 'space-between', gap: space.md }]}>
                <Text style={[styles.code, ltr]}>#{basket.code}</Text>
                <Text style={{ ...T.h2, color: color.success }}>{egp(basket.delivery_fee_cents)}</Text>
              </View>
              <Row
                label={t('route')}
                value={`${basket.shops_count === 1 ? t('pickupOne') : t('pickupMany', { n: basket.shops_count })} · ${kmFromCourier(basket.km_from_courier)}`}
              />
              {Number(basket.delay_minutes ?? 0) >= 25 ? (
                <Text style={[styles.meta, { color: color.danger, fontWeight: '700' }]}>
                  {`الأوردر معاك بقاله ${basket.delay_minutes} دقيقة — العميل مستني.`}
                </Text>
              ) : null}
              <Row
                label={basket.payment_mode === 'cash' ? t('cashYouPayShops') : t('paidByTransfer')}
                value={basket.payment_mode === 'cash' ? egp(basket.cash_basket_cents) : t('noCashNeeded')}
              />
              <Text style={[styles.meta, text]}>
                {basket.ready_at ? t('readyAt', { when: dayTime(basket.ready_at) }) : t('placedAt', { when: dayTime(basket.placed_at) })}
              </Text>
            </View>
          </Tap>
        ))
      )}

      {day ? (
        <Card>
          <H2 style={text}>{t('courierDayTitle')}</H2>
          <Row label={t('courierDayNet')} value={egp(day.earning_cents)} strong />
          <Row label={t('courierDayTrips')} value={t('countTrips', { n: String(day.trips_count) })} />
          {day.unrecorded_count > 0 ? (
            <Note tone="danger">
              {day.unrecorded_count === 1
                ? t('courierDayUnrecorded', { n: '1', amount: egp(day.unrecorded_cents) })
                : t('courierDayUnrecordedMany', { n: String(day.unrecorded_count), amount: egp(day.unrecorded_cents) })}
            </Note>
          ) : null}
          <Divider />
          {day.trips.length === 0 ? <P muted style={text}>{t('courierDayNoTrips')}</P> : null}
          {day.trips.map((trip) => (
            <Row
              key={trip.order_id}
              label={`${orderCode(trip.code)} · ${dayTime(trip.delivered_at)}`}
              value={`${egp(trip.fee_cents)} · ${trip.fee_recorded ? t('feeRecordedYes') : t('feeRecordedNo')}`}
            />
          ))}
        </Card>
      ) : null}

      <ReviewStatus state={review} role="courier" vehicle={vehicle} />
      {review && ((review.missing_documents ?? []).length > 0 || (review.items ?? []).some((item) => item.status === 'rejected' || String(item.status) === 'declined')) ? (
        <DocumentList role="courier" vehicle={vehicle} state={review} onChanged={load} />
      ) : null}

      <RatingsAboutMe role="courier" />

      <SectionTitle>{t('moreActions')}</SectionTitle>
      <View style={{ gap: space.sm }}>
        <ListRow icon="info" title={t('helpCenter')} onPress={() => router.push('/help' as never)} />
      </View>

      <SectionTitle>{t('account')}</SectionTitle>
      <Card>
        <BiometricSetting />
        <DeleteAccount />
      </Card>
      <Btn label={t('signOut')} kind="secondary" onPress={() => signOut()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  avatar: { width: 46, height: 46, borderRadius: 16, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { ...T.h2, color: color.primaryDark },
  name: { ...T.h2, color: color.ink },
  state: { ...T.small, color: color.muted },
  dot: { width: 8, height: 8, borderRadius: 4 },
  smallBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { ...T.h3, color: color.ink },
  cardNote: { ...T.small, color: color.muted },
  stats: { gap: space.sm },
  statBox: {
    flex: 1,
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    paddingVertical: space.md,
    paddingHorizontal: space.sm,
    alignItems: 'center',
    gap: 2,
    ...shadow.card,
  },
  statValue: { ...T.number, color: color.ink, fontSize: 17 },
  statLabel: { ...T.caption, color: color.muted, textAlign: 'center' },
  statUnit: { fontSize: 11, fontWeight: '600', opacity: 0.6 },
  orderCard: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.sm,
    ...shadow.card,
  },
  code: { ...T.h3, color: color.ink },
  meta: { ...T.small, color: color.muted },
  addr: { ...T.small, color: color.faint, flex: 1 },
});
