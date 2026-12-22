import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { supportWhatsappLink } from '../../../src/lib/whatsapp';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { Badge, Btn, Card, Divider, Field, H1, H2, Loading, Note, P, Row, Screen, AppBar } from '../../../src/components/ui';
import { AdCarousel } from '../../../src/components/AdCarousel';
import { dayTime, egp, km, orderCode } from '../../../src/lib/format';
import { useI18n } from '../../../src/lib/i18n';
import { orderCourierPosition, sinceLabel, type CourierPosition } from '../../../src/lib/location';
import { isDroppedConnection, readableDbError } from '../../../src/lib/messages';
import { reportHandled } from '../../../src/lib/errorReport';
import {
  setOrderPaymentChoice,
  claimTransfer,
  getOrder,
  getOrderCode,
  AUTO_CANCEL_NO_COURIER,
  cancelReasonArabic,
  CUSTOMER_SELF_CANCEL,
  customerHeadline,
  customerSafeParcelReason,
  customerSafeShopReason,
  orderCancelReason,
  orderCancelWho,
  orderCourierContact,
  orderDeliveryFeeState,
  orderIdByCode,
  orderPaymentChoice,
  orderShopPayment,
  orderTransition,
  shopTransition,
  type Order,
  type OrderShopPayment,
  keepWaiting,
} from '../../../src/lib/orders';
import { BillCard } from '../../../src/components/Bill';
import { HelpLink } from '../../../src/components/HelpLink';
import { orderBill, type Bill } from '../../../src/lib/bill';
import { PhoneLink } from '../../../src/components/PhoneLink';

import { ProofThread } from '../../../src/components/ProofThread';
import {
  orderProofAdd,
  orderProofDelete,
  orderProofThread,
  pickImageFile,
  proofRemove,
  proofUpload,
  type ProofMessage,
} from '../../../src/lib/proof';
import { myCourierRating, myShopRatings, rateCourier, rateShop, type CourierRating } from '../../../src/lib/ratings';
import { RatingCard } from '../../../src/components/RatingCard';
import { watchChanges } from '../../../src/lib/realtime';
import { NotifyAsk } from '../../../src/components/NotifyAsk';
import { bookingOptions, bookSlot, claimBookingTransfer, slotClock, slotDay, type BookingOptions } from '../../../src/lib/booking';
import { customerHelpBanner } from '../../../src/lib/customerState';

const CANCELLABLE = ['placed', 'confirmed', 'ready', 'assigned'];

// نافذة البحث عن مندوب: ٢٠ دقيقة من لحظة الطلب. العدّاد بيظهر من أول دقيقة،
// وبيقف أول ما مندوب ياخد الطلب. خلوص النافذة مش إلغاء — الطلب مش بيتلغي
// لوحده؛ الرقم بيقول للعميل فاضل قد إيه في النافذة العادية.
const COURIER_SEARCH_MINUTES = 20;

export default function OrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, text, row: dirRow, ltr, status, shopStatus } = useI18n();
  const [order, setOrder] = useState<Order | null>(null);
  // الحجز المسبق بتحويل (المطبخ البيتي): الأوقات المتاحة ورقم التحويل وحالة التحويل.
  const [booking, setBooking] = useState<BookingOptions | null>(null);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [transferRef, setTransferRef] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // آخر مرة عرفنا فيها حاجة عن الطلب. الحالة اللي تحت مش «دلوقتي» غير لما
  // القراءة تنجح: لو النت قطع بنقول إن ده آخر اللي عرفناه، بدل ما الشاشة تفضل
  // بتقول «بندوّر على مندوب» كأنه لسه بيحصل.
  const [lastOkAt, setLastOkAt] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // العمر بيتحرك على الشاشة من غير ما نستنى ريفريش، عشان الخطوة تظهر في وقتها.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 20000);
    return () => clearInterval(timer);
  }, []);
  // عدّاد البحث عن مندوب بينقص كل ثانية، مش كل ٢٠ ثانية زي عمر الطلب: الرقم
  // لازم يتحرك قدام العميل، ويقف أول ما مندوب ياخد الطلب.
  const [searchClock, setSearchClock] = useState(() => Date.now());
  const searchTicking =
    Boolean(order?.placed_at) && !order?.courier_id && ['placed', 'confirmed', 'ready'].includes(order?.status ?? '');
  useEffect(() => {
    if (!searchTicking) return;
    const timer = setInterval(() => setSearchClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [searchTicking]);
  // Cancelling an order cannot be undone, so it takes two taps like deleting an address.
  const [confirmCancel, setConfirmCancel] = useState(false);
  // «هستنى»: العميل بيختار يستنى بدل ما يسيب الطلب معلق في السؤال.
  const [keptWaiting, setKeptWaiting] = useState(false);
  const [courier, setCourier] = useState<{ name: string | null; phone: string | null } | null>(null);
  const [tracking, setTracking] = useState<CourierPosition | null>(null);
  const [payments, setPayments] = useState<Record<string, OrderShopPayment>>({});
  const [reference, setReference] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [thread, setThread] = useState<ProofMessage[]>([]);
  const [payChoice, setPayChoice] = useState<'wallet' | 'card' | null>(null);
  const [feeState, setFeeState] = useState<{ delivery_fee_cents: number; collected_at: string | null } | null>(null);
  const [bill, setBill] = useState<Bill | null>(null);
  const [rating, setRating] = useState<CourierRating | null>(null);
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const [cancelBy, setCancelBy] = useState<'customer' | 'ops' | 'courier' | 'system' | null>(null);
  const [shopRatings, setShopRatings] = useState<Record<string, number>>({});
  const [stars, setStars] = useState(0);
  const [ratingNote, setRatingNote] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      // اللينك ممكن يبقى بكود الطلب (#PJSF) زي ما بيتبعت في الرسايل، مش
      // بالـuuid. من غير التحويل ده الشاشة بتقول «مش متاح» لصاحب الطلب.
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      const realId = isUuid ? id : await orderIdByCode(id);
      const found = realId ? await getOrder(realId) : null;
      setOrder(found);
      // الطلب نفسه هو الحاجة الوحيدة اللي لازم تستنى. الباقي كله مستقل:
      // كانوا **متسلسلين** (كل واحد بيستنى اللي قبله)، وده اللي كان بيخلي
      // الشاشة تاخد ٣–٥ ثواني. دلوقتي بيتطلقوا مع بعض، وكل واحد بيحط نتيجته
      // أول ما توصل، فالشاشة بترسم بأول بيانات بدل ما تستنى آخر واحد.
      setCode(found ? await getOrderCode(found.id) : null);
      if (found) {
        const walletRows = (found.order_shops ?? []).filter((row) => row.payment_method === 'wallet');
        const dead = ['cancelled', 'failed'].includes(found.status);
        void Promise.all([
          found.courier_id
            ? orderCourierContact(found.id).then(setCourier).catch(() => undefined)
            : Promise.resolve(setCourier(null)),
          found.courier_id
            ? orderCourierPosition(found.courier_id).then(setTracking).catch(() => undefined)
            : Promise.resolve(setTracking(null)),
          // The transfer evidence lives on the payment row, so each wallet line
          // is asked for its own reference instead of guessing from the order.
          orderProofThread(found.id).then(setThread).catch(() => undefined),
          orderPaymentChoice(found.id).then(setPayChoice).catch(() => undefined),
          // The bill is generated by the order itself, so the customer reads the
          // same numbers the courier and the shop read.
          orderBill(found.id).then(setBill).catch(() => undefined),
          orderDeliveryFeeState(found.id).then(setFeeState).catch(() => undefined),
          bookingOptions(found.id).then(setBooking).catch(() => undefined),
          dead ? orderCancelReason(found.id).then(setCancelReason).catch(() => undefined) : Promise.resolve(),
          dead ? orderCancelWho(found.id).then(setCancelBy).catch(() => undefined) : Promise.resolve(),
          found.status === 'delivered'
            ? myShopRatings(found.id).then(setShopRatings).catch(() => undefined)
            : Promise.resolve(),
          found.status === 'delivered' && found.courier_id
            ? myCourierRating(found.id).then(setRating).catch(() => undefined)
            : Promise.resolve(),
          Promise.all(
            walletRows.map(async (row) => {
              const payment = await orderShopPayment(row.id).catch(() => null);
              return payment ? ([row.id, payment] as const) : null;
            }),
          ).then((pairs) => {
            const map: Record<string, OrderShopPayment> = {};
            for (const pair of pairs) if (pair) map[pair[0]] = pair[1];
            setPayments(map);
          }),
        ]);
      } else {
        setCourier(null);
        setTracking(null);
        setFeeState(null);
      }
      setLastOkAt(Date.now());
      setStale(false);
    } catch (caught) {
      // القراءة فشلت: اللي على الشاشة قديم، والشاشة لازم تقول كده. لو السبب
      // النت، الكارت اللي تحت بيقولها، فمش محتاجين نفس الجملة فوق كمان.
      const raw = (caught as Error).message;
      setStale(true);
      setError(isDroppedConnection(raw) ? null : readableDbError(raw));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // طول ما القراءة فاشلة بنحاول لوحدينا كل ١٠ ثواني، بدل ما الشخص يقعد يدوس
  // «حدّث» وهو مش عارف إذا الشاشة بتتحدّث ولا لأ.
  const [retryTick, setRetryTick] = useState(0);
  useEffect(() => {
    if (!stale) return;
    const timer = setTimeout(() => {
      setRetryTick((n) => n + 1);
      load();
    }, 10000);
    return () => clearTimeout(timer);
  }, [stale, load, retryTick]);

  // The status changes on the server as the shop and the courier work, so the
  // screen follows the order instead of asking the person to pull to refresh.
  const courierId = order?.courier_id ?? null;
  useEffect(() => {
    if (!id) return;
    return watchChanges(
      `order-${id}`,
      [
        { table: 'orders', filter: `id=eq.${id}` },
        { table: 'order_shops', filter: `order_id=eq.${id}` },
        { table: 'order_proof_messages', filter: `order_id=eq.${id}` },
        {
          table: 'courier_locations',
          ...(courierId ? { filter: `courier_id=eq.${courierId}` } : {}),
          onRow: (row) => {
            const at = row as { lat?: number; lng?: number; seen_at?: string } | null;
            if (!at || at.lat == null || at.lng == null) return;
            setTracking({ lat: at.lat, lng: at.lng, seen_at: at.seen_at ?? new Date().toISOString() });
          },
        },
      ],
      () => load(),
    );
  }, [id, load, courierId]);

  async function act(key: string, run: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await run();
      await load();
    } catch (caught) {
      reportHandled(`customer ${key}`, caught);
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading />;
  if (!order) {
    return (
      <Screen header={<AppBar onBack={() => router.replace('/my-orders')} />}>
        <Note tone="danger">{t('orderUnavailable')}</Note>
      </Screen>
    );
  }

  // كل محلات الطلب ليها رقم تحويل؟ لو أي محل ناقص، مفيش اختيار تحويل.
  // الأرقام بقت من snapshot الفاتورة (order_bill): 0187 سحبت قراءة
  // shops.wallet_number من الحساب المسجّل، وصف المحل جوه الطلب بقى من غيرها.
  const transferShops = bill?.current?.shops ?? [];
  const transferNumbers = transferShops
    .map((row) => (row.wallet_number ?? '').trim())
    .filter((n) => n.length > 0);
  const transferReady = transferShops.length > 0 && transferNumbers.length === transferShops.length;
  const transferNumber = Array.from(new Set(transferNumbers)).join(' · ');
  const shops = order.order_shops ?? [];
  const firstShopId = (shops[0] as { shop_id?: string } | undefined)?.shop_id ?? null;
  // المحل اللي رفض: العميل لازم يقرا «المحل رفض» مش «اتلغى»، لأن «اتلغى» بتخليه
  // يفتكر إنه هو اللي لغى أو إن التطبيق ضيّع الطلب.
  const rejectedStops = shops.filter((row) => (row as { status?: string }).status === 'rejected');
  const parcelRefused = Boolean((order as { parcel_refused_reason?: string | null }).parcel_refused_reason);
  const rejectedShopName =
    (rejectedStops[0] as { shops?: { name?: string } } | undefined)?.shops?.name ?? null;
  const anyPickedUp = shops.some((row) => row.picked_up_at);
  // عمر الطلب بالدقايق، بيتحدّث كل ٢٠ ثانية، عشان خطوات ٢ / ٤ / ١٠ تظهر
  // على الشاشة في وقتها بدل ما تفضل في السيرفر بس.
  const waitedMin = order.placed_at
    ? Math.max(0, Math.floor((nowTick - new Date(order.placed_at).getTime()) / 60000))
    : 0;
  // فاضل كام دقيقة من نافذة البحث عن مندوب. الحساب من placed_at بالساعة
  // الحقيقية (searchClock) مش من waitedMin، عشان الرقم ينقص كل ثانية.
  const searchLeftMin = order.placed_at
    ? Math.max(
        0,
        Math.ceil(
          (new Date(order.placed_at).getTime() + COURIER_SEARCH_MINUTES * 60000 - searchClock) / 60000,
        ),
      )
    : 0;
  // طلب ميت مالوش فاتورة ولا سطر دفع: العميل ما بيدفعش حاجة ومفيش مندوب جاي
  // يستلم. الشاشة كانت بتعرض الإجمالي وسطر «المندوب بياخد من العميل»، وده
  // بيقرأ كأن فيه فلوس لسه مطلوبة منه.
  const dead = order.status === 'cancelled' || order.status === 'failed';
  // الطرد مالوش محل: اللي يهم العميل هو من فين، لفين، والوصف اللي المندوب
  // هيقارن بيه الشنطة عند الاستلام.
  const isParcel = order.kind === 'parcel';
  const pickupStop = isParcel ? ((order.order_shops ?? [])[0] as any) : null;
  // الطرد بيرفضه المندوب، مش المحل. نفس كلمة الحالة ما تنفعش للاتنين.
  const shopRejected = !isParcel && !parcelRefused && rejectedStops.length > 0 && rejectedStops.length === shops.length;
  // اطلبلي: الخدمة والتوصيل بيتحسبوا في رقم واحد على الطلب، والفاتورة في
  // السلة كانت بتفرقهم. بنفرقهم تاني من fee_rule عشان العميل يشوف نفس الكلام.
  const isBuyForMe = order.kind === 'buy_for_me';
  const addonCents = Number(((order as any).fee_rule?.addon_cents ?? 0)) || 0;
  const deliveryOnlyCents = Math.max(0, order.delivery_fee_cents - addonCents);
  // مين بيدوّر على مندوب فعلًا: اطلبلي والطرد المندوب بيشوفهم من أول لحظة،
  // والطلب العادي بعد ما المحل يقبل. قبل كده إحنا مستنيين المحل، والكارت
  // بيقولها بالاسم بدل ما يوعد ببحث مش حاصل.
  const courierSearchStarted = isParcel || isBuyForMe || ['confirmed', 'ready'].includes(order.status);
  const waitingForCourier =
    !order.courier_id && !anyPickedUp && ['placed', 'confirmed', 'ready'].includes(order.status);
  const waitingPrefix = courierSearchStarted ? 'بندور على مندوب' : 'بنستنى المحل يقبل الطلب';
  const waitingTitle =
    searchLeftMin > 0 ? `${waitingPrefix}، فاضل ${searchLeftMin} د` : `${waitingPrefix}، الوقت خلص`;
  const waitingLine =
    searchLeftMin === 0
      ? courierSearchStarted
        ? 'خلص الوقت ولسه مفيش مندوب. الطلب مش هيتلغي لوحده — تقدر تستنى، أو تلغيه مجانًا دلوقتي.'
        : 'المحل لسه ما ردّش. الطلب مش هيتحرك غير لما يقبل، وتقدر تلغيه مجانًا دلوقتي.'
      : courierSearchStarted
        ? 'بنعرض الطلب على أقرب المندوبين، وبنوسّع الدايرة لو محدش خده. تقدر تلغيه مجانًا في أي لحظة قبل ما مندوب يستلم.'
        : waitedMin >= 10
          ? 'المحل ما ردّش لحد دلوقتي، والطلب مش هيتحرك غير لما يقبل. تقدر تكلّم المحل من كارت المحل تحت، أو تلغيه مجانًا من هنا.'
          : 'بلّغنا المحل ومستنيين يرد. أول ما يقبل، الطلب بيتعرض على أقرب مندوبين على طول.';
  const adhocShopName = isBuyForMe || isParcel
    ? ((order.order_shops ?? [])[0] as any)?.adhoc_shop_name ?? null
    : null;
  const buyForMeStatusLabel = (value: string): string => {
    switch (value) {
      case 'placed':
      case 'confirmed':
        return 'بندوّر على مندوب يشتريلك';
      case 'ready':
        return 'بندوّر على مندوب';
      case 'assigned':
        return 'مندوب في الطريق للمحل';
      case 'picking_up':
        return 'المندوب بيشتري';
      case 'delivering':
        return 'الطلب في الطريق ليك';
      case 'delivered':
        return 'اتسلّم';
      case 'cancelled':
      case 'failed':
        return 'اتلغى';
      default:
        return status(value);
    }
  };
  // الطرد مالوش محلات، فلازم كلامه يتكلم عن الطرد والمندوب مش عن المحل.
  const parcelStatusLabel = (value: string): string => {
    switch (value) {
      case 'placed':
      case 'confirmed':
        return 'بندوّر على مندوب يستلم الطرد';
      case 'ready':
        return 'الطرد جاهز، بندوّر على مندوب';
      case 'assigned':
        return 'مندوب في الطريق للاستلام';
      case 'picking_up':
        return 'المندوب استلم الطرد';
      case 'delivering':
        return 'الطرد في الطريق ليك';
      case 'delivered':
        return 'اتسلّم';
      case 'cancelled':
      case 'failed':
        return 'اتلغى';
      default:
        return status(value);
    }
  };
  // عنوان الحالة اللي العميل بيقراها. القاعدة نفسها في src/lib/orders.ts
  // عشان الأوبس يشوف نفس الجملة على شاشة الطلب.
  const customerHeadlineText = customerHeadline({
    status: order.status,
    hasCourier: Boolean(order.courier_id),
    pickedUp: anyPickedUp,
    stops: shops.map((row) => ({ status: row.status })),
  });
  const canCancel = CANCELLABLE.includes(order.status) && !anyPickedUp;
  const rejected = shops.filter((row) => row.status === 'rejected').length;
  const finished = ['delivered', 'cancelled', 'failed'].includes(order.status);
  const orderLive = !['delivered', 'cancelled', 'failed'].includes(order.status);
  // لافتة المساعدة بتتحسب من الحالة نفسها (customerState): مفيش لافتة على
  // طلب خلص، والكلام عن المندوب بس لو فيه مندوب فعلًا.
  const helpBanner = customerHelpBanner({
    status: order.status,
    needsHelp: order.needs_help,
    hasCourier: Boolean(order.courier_id),
    pickedUp: anyPickedUp,
  });
  // من لحظة ما الطلب دخل «في الطريق» — المرساة الثابتة delivering_since،
  // مش updated_at (أي كتابة على الطلب بترجّع updated_at).
  const delayedMinutes = order.delivering_since
    ? Math.max(0, Math.floor((Date.now() - new Date(order.delivering_since).getTime()) / 60000))
    : 0;

  return (
    <Screen
      header={<AppBar title={t('myOrders')} onBack={() => router.replace('/my-orders')} />}
      // زرار تواصل واحد بس: بعد ما الطلب يخلص يبقى «كلّمنا على واتساب» اللي تحت،
      // ومش بنعرض «كلّمنا» العام معاه.
      hideContact={order.status === 'delivered' || order.status === 'cancelled'}>
      <View style={[dirRow, { justifyContent: 'space-between', alignItems: 'center' }]}>
        {order.status === 'delivered' ? <AdCarousel slotKey="order_delivered" /> : null}
        <H1>{orderCode(order.code)}</H1>
        <Badge
          label={
            parcelRefused
              ? 'المندوب رفض الطرد'
              : shopRejected
              ? 'المحل رفض الطلب'
              : isParcel
                ? parcelStatusLabel(order.status)
                : isBuyForMe
                  ? buyForMeStatusLabel(order.status)
                  : customerHeadlineText
          }
          tone={order.status === 'cancelled' || order.status === 'failed' ? 'danger' : 'ok'}
        />
      </View>
      <P muted style={ltr}>
        {dayTime(order.placed_at)}
      </P>
      {error ? <Note tone="danger">{error}</Note> : null}
      {/* سبب الإلغاء بالنص اللي جاي من السيرفر — مش كود. الطلب اللي المحل
          ما ردش عليه بيقول للعميل إنه اتلغى وإن مفيش دفع، والزرار بيرجّعه
          للمحل نفسه بضغطة بدل ما يدوّر عليه تاني. */}
      {dead && order.cancel_reason ? <Note tone="danger">{order.cancel_reason}</Note> : null}
      {/* المندوب مش قادر يوصّل: ده مش إلغاء ومش فشل. العميل لازم يطمن إن حد
          شغال على حالته، وإن الطلب لسه ماشي — مش يشوف «اتلغى» ويفتكر إن
          الأكل راح عليه. النص مقصود إنه ما يوعدش بوقت. */}
      {helpBanner ? <Note tone="warn">{helpBanner}</Note> : null}
      {/* الطلب مش بيتلغي لوحده (قرار ١٥ ديسمبر): كان مكتوب هنا إنه بيتلغي لوحده
          لو المحل ما ردش، وده كان بيوعد العميل بحاجة مش بتحصل ويخليه يستنى
          إلغاء مش جاي. الكارت اللي تحت بيقول إحنا مستنيين إيه، والسطر ده
          بيطمّنه إن القرار في إيده. */}
      {order.status === 'placed' ? (
        <Note tone="warn">الطلب مش بيتلغي لوحده. إحنا بنفضل نحاول نوصلك، وتقدر تلغي إنت في أي وقت.</Note>
      ) : null}
      {order.status === 'cancelled' && firstShopId ? (
        <Btn label="اطلبه تاني" onPress={() => router.push(`/shop/${firstShopId}` as never)} />
      ) : null}
      {/* طلب ملغي أو خلص خلاص: مفيش حاجة بتتحرك ومفيش مندوب جاي، فطمأنة
          الإشعارات فوقه كانت بتوعد بحاجة مش موجودة. */}
      {!dead && order.status !== 'delivered' ? (
        <>
          <HelpLink slug="customer-late" text="الطلب اتأخر؟" />
          <NotifyAsk />
        </>
      ) : null}
      {isParcel ? (
        <Card>
          <H2 style={text}>طرد</H2>
          <Row label="من" value={pickupStop?.adhoc_shop_name ?? '—'} />
          {pickupStop?.adhoc_shop_address ? <Row label="مكان الاستلام" value={pickupStop.adhoc_shop_address} /> : null}
          <Row label="إلى" value={order.delivery_address_text} />
          <Row label="وصف الطرد" value={order.parcel_description ?? '—'} />
          {order.parcel_description ? (
            <Note>المندوب بيقارن الطرد بالوصف ده قبل ما يستلمه، ولو مش مطابق بيرفضه.</Note>
          ) : null}
        </Card>
      ) : null}
      {/* كارت واحد لمرحلة «لسه مفيش مندوب»: العدّاد من أول دقيقة، وكلام بيقول
          إحنا مستنيين إيه دلوقتي، وإلغاء مجاني بضغطة — الطلب قبل ما مندوب
          يستلمه مفيهوش أي مبلغ مدفوع، فالإلغاء مش بيخصم منه حاجة. */}
      {waitingForCourier ? (
        <Card>
          <H2 style={text}>{waitingTitle}</H2>
          <P muted style={text}>{waitingLine}</P>
          <Btn
            label="إلغاء الطلب مجانًا"
            kind="danger"
            busy={busy === 'cancel'}
            onPress={() => act('cancel', () => orderTransition(order.id, 'cancelled', CUSTOMER_SELF_CANCEL))}
          />
        </Card>
      ) : null}
      {stale ? (
        <Card>
          <P style={text}>
            {lastOkAt
              ? `مش قادرين نحدّث الطلب. اللي تحت ده آخر حاجة عرفناها، من ${Math.max(1, Math.round((nowTick - lastOkAt) / 60000))} دقيقة، وبنحاول تاني.`
              : 'مش قادرين نقرا الطلب دلوقتي. بنحاول تاني.'}
          </P>
          <Btn label={t('refresh')} kind="secondary" small onPress={load} />
        </Card>
      ) : null}
      {stale ? null : <Btn label={t('refresh')} kind="ghost" small onPress={load} />}

      {['delivering', 'assigned', 'picking_up'].includes(order.status) ? (
        <Card>
          <H2 style={text}>{t('codeForCourier')}</H2>
          <P style={text}>{t('codeNote')}</P>
          <H1 style={{ textAlign: 'center', letterSpacing: 6 }}>{code ?? '—'}</H1>
          <HelpLink slug="customer-code-handover" text="كود التسليم مش شغال؟" />
        </Card>
      ) : null}

      {/* الحجز المسبق بتحويل — للمطابخ البيتية اللي بتحدد أوقات. النص اللي
          بيقول «المنصة مش وسيط» شرط، ومكتوب قبل التحويل مش بعده. */}
      {booking && booking.slots.length > 0 && !finished ? (
        <Card>
          <H2 style={text}>احجز ميعاد</H2>
          {booking.scheduled_for ? (
            <>
              <Row label="ميعادك" value={slotDay(booking.scheduled_for.slice(0, 10))} />
              {booking.transfer_state === 'confirmed' ? (
                <Note tone="ok">المطبخ أكد إنه استلم التحويل ✓</Note>
              ) : (
                <>
                  <Divider />
                  <H2 style={text}>التحويل</H2>
                  <P style={text}>
                    التحويل بيروح للمطبخ مباشرة، وإحنا مش وسيط ومش ضامن. حوّل على الرقم اللي تحت، وبعدها اكتب رقم العملية هنا.
                  </P>
                  {booking.wallet_number ? <Row label="حوّل على" value={booking.wallet_number} ltr /> : <Note tone="warn">المطبخ لسه ما حطش رقم محفظته. كلّمه من صفحة المحل.</Note>}
                  <Field label="رقم العملية (اختياري)" value={transferRef} onChangeText={setTransferRef} />
                  <Btn
                    label={booking.transfer_state === 'claimed' ? 'قلت إنك حوّلت — مستنيين تأكيد المطبخ' : 'أنا حوّلت'}
                    busy={bookingBusy}
                    disabled={booking.transfer_state === 'claimed'}
                    onPress={async () => {
                      setBookingBusy(true);
                      try {
                        await claimBookingTransfer(order.id, transferRef.trim());
                        setBooking(await bookingOptions(order.id));
                      } catch (e: any) {
                        setError(readableDbError(e?.message ?? 'مش نفع'));
                      } finally {
                        setBookingBusy(false);
                      }
                    }}
                  />
                </>
              )}
            </>
          ) : (
            <>
              <P muted style={text}>المطبخ بيسأل تحب توصلك إمتى. اختار وقت فاضي، وبعدها بتحوّل له مباشرة.</P>
              <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
                {booking.slots.map((slot) => (
                  <Btn
                    key={slot.slot_id}
                    small
                    kind="secondary"
                    label={`${slotDay(slot.day)} · ${slotClock(slot.from_time)}`}
                    busy={bookingBusy}
                    disabled={slot.left <= 0}
                    onPress={async () => {
                      setBookingBusy(true);
                      try {
                        await bookSlot(order.id, slot.slot_id);
                        setBooking(await bookingOptions(order.id));
                        await load();
                      } catch (e: any) {
                        setError(readableDbError(e?.message ?? 'مش نفع'));
                      } finally {
                        setBookingBusy(false);
                      }
                    }}
                  />
                ))}
              </View>
            </>
          )}
        </Card>
      ) : null}

      {/* المندوب أخد وقت أطول: العميل لازم يعرف من الشاشة، مش يستنى برة.
          الرقم من delivering_since. زرار الاتصال ظاهر معاه عشان يطمن بنفسه. */}
      {anyPickedUp && orderLive && delayedMinutes >= 25 ? (
        <Card>
          <H2 style={text}>المندوب أخد وقت أطول</H2>
          <P style={text}>{`الطلب مع المندوب بقاله ${delayedMinutes} دقيقة. لو محتاج تطمن، كلّمه.`}</P>
          <PhoneLink phone={courier?.phone ?? null} />
        </Card>
      ) : null}

      {order.courier_id ? (
        <Card>
          {/* المندوب بيتسند على الطلب من أول ما محل واحد يقبل، والمحل لسه
              بيجهّز. فالعميل لازم يقرا إنه محجوز للطلب ده، مش إنه في السكة:
              اسم ورقم من غير جملة زي دي بيخلّي اللي قاعد يستنى يفتكره جاي. */}
          <H2 style={text}>{anyPickedUp ? t('courierWord') : 'المندوب المحجوز لطلبك'}</H2>
          {courier?.name ? <P style={text}>{courier.name}</P> : null}
          {anyPickedUp ? (
            <PhoneLink phone={courier?.phone ?? null} />
          ) : (
            <P muted style={text}>لسه بيستلم من المحل. مش هيوصلك غير لما المحل يخلّص ويستلم الطلب.</P>
          )}
          {tracking && ['assigned', 'picking_up', 'delivering'].includes(order.status) ? (
            <View style={{ gap: 6, marginTop: 8 }}>
              <Row label="آخر تحديث لموقع المندوب" value={sinceLabel(tracking.seen_at)} />
              {/* موقع قديم مش موقع حالّ: بنقول للعميل إنه قديم، والخريطة
                  بتتفتح على آخر مكان معروف مش على إنه دلوقتي. */}
              {Date.now() - new Date(tracking.seen_at).getTime() > 5 * 60 * 1000 ? (
                <Note tone="warn">موقع المندوب قديم. اللي تحت آخر مكان معروف، مش مكانه دلوقتي.</Note>
              ) : null}
              <Btn
                label={Date.now() - new Date(tracking.seen_at).getTime() > 5 * 60 * 1000 ? 'شوف آخر مكان معروف' : 'شوف المندوب على الخريطة'}
                kind="ghost"
                small
                onPress={() =>
                  Linking.openURL(
                    `https://www.openstreetmap.org/?mlat=${tracking.lat}&mlon=${tracking.lng}#map=17/${tracking.lat}/${tracking.lng}`,
                  )
                }
              />
            </View>
          ) : null}
        </Card>
      ) : null}

      {order.status === 'delivered' && order.courier_id ? (
        <Card>
          <H2 style={text}>{t('rateTitle')}</H2>
          {rating ? (
            <P muted style={text}>
              {t('ratedThanks', { stars: String(rating.stars) })}
            </P>
          ) : (
            <>
              <P muted style={text}>
                {t('rateBody')}
              </P>
              <View style={[dirRow, { gap: 6, justifyContent: 'space-between' }]}>
                {[1, 2, 3, 4, 5].map((value) => (
                  <View key={value} style={{ flex: 1 }}>
                    <Btn
                      label={`${value} ★`}
                      small
                      kind={stars === value ? 'ok' : 'ghost'}
                      onPress={() => setStars(value)}
                    />
                  </View>
                ))}
              </View>
              <Field label={t('transferNoteLabel')} value={ratingNote} onChangeText={setRatingNote} />
              <Btn
                label={t('rateSubmitCourier')}
                busy={busy === 'rate'}
                disabled={stars === 0}
                onPress={() =>
                  act('rate', async () => {
                    await rateCourier(order.id, order.courier_id as string, stars, ratingNote);
                    setStars(0);
                    setRatingNote('');
                  })
                }
              />
            </>
          )}
        </Card>
      ) : null}

      <Card>
        <H2 style={text}>{t('deliverTo')}</H2>
        <P style={text}>{order.delivery_address_text}</P>
        {order.delivery_notes ? (
          <View style={{ gap: 2 }}>
            <P muted style={text}>
              {t('yourNote')}
            </P>
            <P style={text}>{order.delivery_notes}</P>
          </View>
        ) : null}
      </Card>

      {/* Only when the order actually carries on: with every stop rejected the
          order is cancelled, and "it carries on with the rest" would be a lie. */}
      {rejected > 0 && rejected < shops.length ? (
        <Note>{rejected === 1 ? t('rejectedOne') : t('rejectedMany', { n: rejected })}</Note>
      ) : null}

      {shops.filter(() => !isParcel).map((row) => (
        <Card key={row.id}>
          <View style={[dirRow, { justifyContent: 'space-between', alignItems: 'center' }]}>
            <H2 style={text}>{row.shops?.name ?? (row as any).adhoc_shop_name ?? t('shopWord')}</H2>
            <Badge
              // A finished order is not waiting on anything, so the shop row
              // shows the order's own ending instead of its last live state.
              label={
                finished
                  ? status(order.status)
                  : isBuyForMe && row.status === 'accepted'
                    ? 'بندوّر على مندوب يشتريلك'
                    : // stop_status ما بيعدّيش «ready» بعد الاستلام، فالحقيقة في
                      // picked_up_at. من غيرها العميل بيقرا «جاهز للاستلام» والمندوب
                      // ماشي بالأكل، والعنوان فوقه بيقول إنه في السكة.
                      row.picked_up_at
                      ? t('pickedUp')
                      : shopStatus(row.status)
              }
              tone={
                finished
                  ? order.status === 'delivered'
                    ? 'ok'
                    : 'danger'
                  : row.status === 'rejected'
                    ? 'danger'
                    : row.status === 'ready'
                      ? 'ok'
                      : 'warn'
              }
            />
          </View>
          {order.status === 'delivered' ? (
            <>
              <Divider />
              <RatingCard
                title={t('rateShopTitle')}
                body={t('rateShopBody')}
                submitLabel={t('rateSubmitShop')}
                thanks={(stars) => t('rateShopThanks', { stars: String(stars) })}
                current={shopRatings[row.shop_id] ?? null}
                onSubmit={async (stars, note) => {
                  await rateShop(order.id, row.shop_id, stars, note);
                  setShopRatings((prev) => ({ ...prev, [row.shop_id]: stars }));
                }}
              />
            </>
          ) : null}
          {row.reject_reason ? <Note tone="danger">{customerSafeShopReason(row.reject_reason)}</Note> : null}
          <Divider />
          {(row.order_items ?? []).map((item) => (
            <Row key={item.id} label={`${item.quantity} × ${item.name}`} value={egp(item.line_total_cents)} />
          ))}
          <Divider />
          <Row label={t('subtotal')} value={egp(row.subtotal_cents)} strong />
          <Row
            label={t('payment')}
            value={
              row.payment_method === 'cash'
                ? t('cashOnDelivery')
                : `${t('walletTransfer')}${row.wallet_number_snapshot ? ` ← ${row.wallet_number_snapshot}` : ''}`
            }
          />
          {row.payment_method === 'wallet' ? (
            <View style={{ gap: 8 }}>
              <P muted style={text}>
                {t('deliveryCashToCourier', { amount: egp(order.delivery_fee_cents) })}
              </P>
              <ProofThread
                messages={thread.filter((message) => message.order_shop_id === row.id)}
                onDelete={(message) =>
                act(`del-${message.id}`, async () => {
                  const path = await orderProofDelete(message.id);
                  if (path) await proofRemove(path);
                  setThread(await orderProofThread(order.id).catch(() => []));
                })
              }
              />
              {row.payment_status === 'transfer_confirmed' ? (
                <Note tone="ok">{t('transferConfirmed')}</Note>
              ) : null}
              {row.payment_status === 'transfer_claimed' ? (
                <>
                  {/* A closed order is not waiting for the shop to confirm anything,
                      but the customer still needs his own transaction number. */}
                  {orderLive ? <Note>{t('transferClaimedWait')}</Note> : null}
                  {payments[row.id]?.transfer_reference ? (
                    <Row label={t('transferRefLabel')} value={payments[row.id].transfer_reference ?? ''} ltr />
                  ) : null}
                </>
              ) : null}
              {orderLive ? (
                <View style={{ gap: 10 }}>
                  <P muted style={text}>
                    {t('proofHint')}
                  </P>
                  <Field label={t('transferNoteLabel')} value={transferNote} onChangeText={setTransferNote} />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Btn
                      label={t('proofAddPicture')}
                      kind="ghost"
                      busy={busy === `proof-${row.id}`}
                      onPress={() =>
                        act(`proof-${row.id}`, async () => {
                          const file = await pickImageFile();
                          if (!file) return;
                          const path = await proofUpload(order.id, file);
                          await orderProofAdd(row.id, transferNote.trim() || null, path);
                          setTransferNote('');
                        })
                      }
                    />
                    <Btn
                      label={t('proofSend')}
                      kind="ghost"
                      busy={busy === `say-${row.id}`}
                      disabled={transferNote.trim().length === 0}
                      onPress={() =>
                        act(`say-${row.id}`, async () => {
                          await orderProofAdd(row.id, transferNote.trim(), null);
                          setTransferNote('');
                        })
                      }
                    />
                  </View>
                  {row.payment_status === 'unpaid' ? (
                    <>
                      <Field
                        label={t('transferRefOptionalLabel')}
                        value={reference}
                        onChangeText={setReference}
                        placeholder={t('transferRefPlaceholder')}
                      />
                      <Btn
                        label={t('transferClaimBtn')}
                        busy={busy === `claim-${row.id}`}
                        onPress={() =>
                          act(`claim-${row.id}`, async () => {
                            await claimTransfer(row.id, reference.trim(), transferNote.trim() || null);
                            setReference('');
                            setTransferNote('');
                          })
                        }
                      />
                    </>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}
          {row.payment_method !== 'wallet' ? (
            <View style={{ gap: 8 }}>
              <ProofThread
                title={t('chatTitle')}
                messages={thread.filter((message) => message.order_shop_id === row.id)}
                onDelete={(message) =>
                act(`del-${message.id}`, async () => {
                  const path = await orderProofDelete(message.id);
                  if (path) await proofRemove(path);
                  setThread(await orderProofThread(order.id).catch(() => []));
                })
              }
              />
              {orderLive ? (
                <View style={{ gap: 10 }}>
                  <P muted style={text}>
                    {t('proofHintCash')}
                  </P>
                  <Field label={t('chatMessageLabel')} value={transferNote} onChangeText={setTransferNote} />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Btn
                      label={t('chatAddPicture')}
                      kind="ghost"
                      busy={busy === `proof-${row.id}`}
                      onPress={() =>
                        act(`proof-${row.id}`, async () => {
                          const file = await pickImageFile();
                          if (!file) return;
                          const path = await proofUpload(order.id, file);
                          await orderProofAdd(row.id, transferNote.trim() || null, path);
                          setTransferNote('');
                        })
                      }
                    />
                    <Btn
                      label={t('proofSend')}
                      kind="ghost"
                      busy={busy === `say-${row.id}`}
                      disabled={transferNote.trim().length === 0}
                      onPress={() =>
                        act(`say-${row.id}`, async () => {
                          await orderProofAdd(row.id, transferNote.trim(), null);
                          setTransferNote('');
                        })
                      }
                    />
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
          {row.status === 'pending' ? (
            <Btn
              label={t('removeShop')}
              kind="ghost"
              small
              busy={busy === row.id}
              onPress={() => act(row.id, () => shopTransition(row.id, 'dropped'))}
            />
          ) : null}
        </Card>
      ))}

      {bill && !dead ? <BillCard bill={bill} /> : null}

      {/* طلب ميت مالوش إجمالي ولا رسوم توصيل. كان الكارت بيقول «مفيش مبلغ
          مستحق» وفي السطر اللي بعده ٧٨ جنيه، وده تناقض على شاشة واحدة. */}
      {dead ? null : (
      <Card>
        <H2 style={text}>{t('total')}</H2>
        <Row label={t('itemsLabel')} value={egp(order.basket_total_cents)} />
        <Row label={t('deliveryCashShort')} value={egp(deliveryOnlyCents)} />
        {addonCents > 0 ? <Row label="خدمة الشراء" value={egp(addonCents)} /> : null}
        {feeState?.collected_at ? (
          <Note tone="ok">{t('deliveryFeeTakenNote', { amount: egp(feeState.delivery_fee_cents) })}</Note>
        ) : null}
        <Row
          label={t('route')}
          value={`${km(order.straight_km)} · ${t('chargedKm', { n: order.chargeable_km })}`}
        />
        <Divider />
        <Row label={t('total')} value={egp(order.total_cents)} strong />
        {dead ? null : (
          <Row label={t('payment')} value={order.payment_mode === 'cash' ? t('cash') : t('walletTransfer')} />
        )}
        {dead ? (
          <Note tone="danger">الطلب اتلغى، فمفيش مبلغ مستحق ومفيش مندوب جاي يستلم حاجة.</Note>
        ) : null}
        <Divider />
        <HelpLink slug="customer-total-changed" text="الفلوس مش مظبوطة؟" />
        {/* كاش: العميل بيدفع للمندوب عند التسليم، فمفيش اختيار أصلاً والسطر
            كان بيقول «لسه ما اختارش» كأن فيه خطوة ناقصة. */}
        {order.payment_mode === 'wallet' && !dead ? (
          <HelpLink slug="customer-transfer-not-received" text="حوّلت والمحل بيقول مش واصل؟" />
        ) : null}
        {dead ? null : (
          <Row
            label={t('payChoiceTitle')}
            value={payChoice === 'wallet' ? 'تحويل للمحل' : t('cashToCourier')}
          />
        )}
        {dead ? null : order.payment_mode === 'wallet' ? (
          <HelpLink slug="customer-transfer-not-received" text="حوّلت والمحل بيقول مش واصل؟" />
        ) : null}
        {/* طريقتين للدفع زي ما هو متفق: كاش للمندوب عند الباب، أو تحويل للمحل
            على رقمه. التحويل بيظهر بس لما كل محلات الطلب ليها رقم — لو محل
            واحد من غير رقم، الكاش هو الطريق الوحيد ومفيش اختيار وهمي. */}
        {orderLive ? (
          transferReady ? (
            <>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn
                  label="كاش للمندوب"
                  kind={payChoice === 'wallet' ? 'ghost' : 'primary'}
                  small
                  busy={busy === 'pay-cash'}
                  onPress={() =>
                    act('pay-cash', async () => {
                      await setOrderPaymentChoice(order.id, null);
                      setPayChoice(null);
                    })
                  }
                />
                <Btn
                  label="تحويل للمحل"
                  kind={payChoice === 'wallet' ? 'primary' : 'ghost'}
                  small
                  busy={busy === 'pay-wallet'}
                  onPress={() =>
                    act('pay-wallet', async () => {
                      await setOrderPaymentChoice(order.id, 'wallet');
                      setPayChoice('wallet');
                    })
                  }
                />
              </View>
              <P muted>
                {payChoice === 'wallet'
                  ? `حوّل ${egp(order.basket_total_cents)} على ${transferNumber}، وأجرة التوصيل (${egp(order.delivery_fee_cents)}) بتتدفع كاش للمندوب عند الباب.`
                  : 'بتدفع للمندوب كاش عند الباب: تمن الطلب وأجرة التوصيل مع بعض.'}
              </P>
            </>
          ) : (
            <P muted>الدفع كاش للمندوب عند الباب. المحل مش حاطط رقم للتحويل.</P>
          )
        ) : null}
      </Card>

      )}

      {(order as { parcel_refused_reason?: string | null }).parcel_refused_reason ? (
        <Card>
          <H2 style={text}>المندوب رفض الطرد</H2>
          <P style={text}>{customerSafeParcelReason((order as { parcel_refused_reason?: string | null }).parcel_refused_reason)}</P>
          <Note tone="ok">مفيش أي مبلغ مستحق عليك.</Note>
        </Card>
      ) : null}
      {order.status === 'cancelled' && cancelReason ? (
        <Card>
          <H2 style={text}>{t('whyCancelled')}</H2>
          {shopRejected ? (
            <P style={text}>
              {rejectedShopName
                ? `${rejectedShopName} رفض الطلب، فمفيش حاجة هتتبعت ومفيش فلوس عليك.`
                : 'المحل رفض الطلب، فمفيش حاجة هتتبعت ومفيش فلوس عليك.'}
            </P>
          ) : (
            <P style={text}>{cancelReasonArabic(cancelReason, t('cancelNoCourier'), cancelBy === 'customer' ? 'customer' : 'other')}</P>
          )}
          {/* الفلوس في كارت الإلغاء نفسه: كارت الإجمالي كله بيتشال على الطلب
              الملغي، فالطمأنة لازم تكون هنا وإلا تختفي معاه. */}
          <Note tone="ok">مفيش أي مبلغ مستحق عليك، ومفيش مندوب جاي يستلم حاجة.</Note>
          {/* العميل لسه بيقرر يجرّب تاني ولا لأ: لازم يكون في وشه طريق، مش زرار تحديث. */}
          {firstShopId ? (
            <Btn label="اطلب تاني من نفس المحل" onPress={() => router.push(`/shop/${firstShopId}` as never)} />
          ) : null}
          <Btn label="شوف محلات تانية" kind="secondary" onPress={() => router.push('/customer' as never)} />
        </Card>
      ) : null}

      {canCancel && !waitingForCourier ? (
        <Btn
          label={confirmCancel ? `${t('cancelOrderConfirm')} ${orderCode(order.code)}` : t('cancelOrder')}
          kind="danger"
          busy={busy === 'cancel'}
          onPress={() => {
            if (!confirmCancel) {
              setConfirmCancel(true);
              return;
            }
            setConfirmCancel(false);
            // Stored as Arabic on purpose: this reason is read by the shop and by
            // the ops console, which are Arabic whatever language the phone is in.
            act('cancel', () => orderTransition(order.id, 'cancelled', CUSTOMER_SELF_CANCEL));
          }}
        />
      ) : null}
      {orderLive && !canCancel && anyPickedUp ? (
        <P muted style={text}>{t('cancelClosedAfterPickup')}</P>
      ) : null}

      {/* الشرح ده عن السلة اللي فيها أكتر من محل. على طلب ملغي أو محل واحد
          بيبقى كلام مالهوش لازمة في وش عميل مش عارف يعمل إيه. */}
      {!dead && shops.length > 1 ? (
        <P muted style={text}>
          {t('closingNote')}
        </P>
      ) : null}

      {/* «كلّمنا» بعد ما الطلب يخلص بس (اتسلّم أو اتلغى): قبل كده العميل عنده
          خطوات في الشاشة، وبعد كده مفيش حاجة يعملها غير إنه يسأل.
          مفيش أي حاجة عن العنوان في نص الرسالة — اللينك بيفتح واتساب الدعم
          بكود الطلب بس. */}
      {order.status === 'delivered' || order.status === 'cancelled' ? (
        <Btn
          label="كلّمنا على واتساب"
          kind="ghost"
          small
          onPress={() => {
            Linking.openURL(supportWhatsappLink(`طلب #${order.code}`)).catch(() => undefined);
          }}
        />
      ) : null}
    </Screen>
  );
}
