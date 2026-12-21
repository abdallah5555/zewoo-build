import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { Badge, Btn, Card, Divider, Field, H1, H2, Loading, Note, P, Row, Screen, AppBar } from '../../../src/components/ui';
import { PhoneLink, StopActions } from '../../../src/components/PhoneLink';
import { BillCard } from '../../../src/components/Bill';
import { orderBill, type Bill } from '../../../src/lib/bill';
import { courierOrderWord, customerSafeShopReason, orderPaymentChoice, PARCEL_REFUSE_REASONS } from '../../../src/lib/orders';
import { watchChanges } from '../../../src/lib/realtime';
import {
  claimBasket,
  collectCash,
  courierDay,
  collectCashStop,
  collectDebt,
  collectDeliveryFee,
  orderDebtShare,
  deliveryFeeState,
  flagDeliveryProblem,
  deliverBasket,
  getBasket,
  orderCustomerId,
  courierCustomerContact,
  parcelConfirmMatch,
  parcelRefuse,
  parcelSetPhoto,
  COURIER_RELEASE_REASONS,
  releaseBasket,
  cantReach,
  cantReachPhoto,
  COURIER_RELEASE_ENABLED,
  pickupStop,
  rejectBasket,
  type CourierBasket,
  type CourierDay,
  type CourierStop,
} from '../../../src/lib/courier';
import { dayTime, egp, km, ORDER_STATUS, SHOP_STATUS } from '../../../src/lib/format';
import { useI18n } from '../../../src/lib/i18n';
import { claimRefusalArabic, readableDbError } from '../../../src/lib/messages';

import { reportHandled } from '../../../src/lib/errorReport';
import { myCustomerRatings, rateCustomer } from '../../../src/lib/ratings';
import { RatingCard } from '../../../src/components/RatingCard';
import { ProofThread } from '../../../src/components/ProofThread';
import { orderProofAdd, orderProofThread, pickImageFile, proofUpload, type ProofMessage } from '../../../src/lib/proof';
import { pickImage } from '../../../src/lib/pickImage';
import { shopKinds } from '../../../src/lib/shops';
import { photoButtonKey, photoThingForShops, photoWordKey, type ShopKind } from '../../../src/lib/shopWording';

type Tr = (key: any, vars?: Record<string, string | number>) => string;

function paidLabel(stop: CourierStop, t: Tr): string {
  if (stop.payment_method === 'wallet') return t('paidByTransfer');
  return stop.payment_status === 'cash_paid_to_shop' ? t('cashPaid') : t('cashToShop');
}

export default function CourierBasketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, text, shopStatus, status } = useI18n();
  // قرار main (١٧ ديسمبر): تأكيد الرقم مش بوابة شغل للمندوب — علامة ثقة بس.
  // فمفيش بوابة هنا خالص: البلوك اللي كان بيرسم `NumberConfirm` كان بيقعد على
  // `numberOk` ثابت = true، يعني **ما كانش بيترسم أبدًا**، والدالة اللي بتعيد
  // قراءة الرقم كانت بتضيع نتيجتها. اتشالوا بدل ما يفضلوا كود بيدّعي بوابة.
  const [basket, setBasket] = useState<CourierBasket | null>(null);
  // نوع محلات السلة: بيفرق في كلمة الصورة بس (طبق / حاجة).
  const [kinds, setKinds] = useState<Record<string, ShopKind>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // نصيب الدين اللي بيتحصل مع الطلب ده (لو العميل عليه دين).
  const [debtShare, setDebtShare] = useState(0);
  const [code, setCode] = useState('');
  // دوسة على زرار مقفول: السطر بيتحوّل أحمر عشان الدوسة تبان إنها وصلت.
  const [nudge, setNudge] = useState(0);
  // سبب رفض «خد السلة» — بيتكتب جنب الزرار نفسه ويفضل ظاهر ٩ ثواني.
  const [claimRefusal, setClaimRefusal] = useState<string | null>(null);
  const [customer, setCustomer] = useState<{ name: string | null; phone: string | null } | null>(null);
  const [bill, setBill] = useState<Bill | null>(null);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerRating, setCustomerRating] = useState<Record<string, number>>({});
  const [payChoice, setPayChoice] = useState<'wallet' | 'card' | null>(null);
  const [chat, setChat] = useState<ProofMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [refuseReason, setRefuseReason] = useState('');
  // سيب الطلب: بيختار سبب من قايمة، والطلب بيرجع يستنى مندوب تاني.
  const [releasing, setReleasing] = useState(false);
  // صورة الأكل: شرط لقرار الأوبس، مش اختيارية. المسار بيتربط بالطلب.
  const [foodPhoto, setFoodPhoto] = useState<string | null>(null);
  // أسباب «مش قادر أوصل» بعد الاستلام. بتتسجل زي ما هي في الطلب.
  const FAIL_REASONS = [
    'العميل مش بيرد أو مش موجود.',
    'العنوان غلط أو مش لاقي المكان.',
    'حصلت مشكلة مع العميل.',
    'حاجة طارئة عندي.',
  ];
  const [failReason, setFailReason] = useState<string | null>(null);
  const [releaseReason, setReleaseReason] = useState('');
  // The fee is money in his hand, so the screen reads the ledger row instead of
  // a payload flag that the server no longer sends.
  const [feeTaken, setFeeTaken] = useState<boolean | null>(null);
  // المندوب واقف على الباب والعميل مش بيدفع أو مش بيدّي الكود: لازم يبقى معاه
  // زرار يبلّغ بيه الإدارة، مش يفضل واقف بلا حركة.
  const [helpSent, setHelpSent] = useState<'pay' | 'code' | null>(null);
  // ملخّص إغلاق المشوار: بيتقرا من `courier_day` نفسه اللي شاشة «يومك» بتقرا منه،
  // عشان الرقم هنا والرقم هناك ما يختلفوش أبدًا.
  const [day, setDay] = useState<CourierDay | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      const found = await getBasket(id);
      setBasket(found);
      // نوع المحلات بيتقرا لوحده (قراية عادية، مش RPC) — لو فشلت الكلمة تبقى «الطلب».
      if (found) setKinds(await shopKinds(found.shops.map((stop) => stop.shop_id)).catch(() => ({})));
      setFeeTaken(found?.mine ? (await deliveryFeeState(id).catch(() => null))?.collected_at != null : null);
      setDebtShare(await orderDebtShare(id).catch(() => 0));
      setCustomer(await courierCustomerContact(id).catch(() => null));
      setChat(await orderProofThread(id).catch(() => []));
      setPayChoice(await orderPaymentChoice(id).catch(() => null));
      // The bill appears the moment the courier has the order, never before.
      setBill(found?.mine ? await orderBill(id).catch(() => null) : null);
      // The customer id is on the order itself, so the courier rates the same
      // person the order was placed by.
      setCustomerId(await orderCustomerId(id));
      setCustomerRating(await myCustomerRatings([id], 'courier').catch(() => ({})));
      setDay(found?.mine && found.status === 'delivered' ? await courierDay().catch(() => null) : null);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, [id]);

  // المشوار بيتقفل على الشاشة دي نفسها: لحظة التسليم الحالة بتتغيّر والقراية
  // اللي جت مع التحميل كانت قبلها، فأرقام اليوم كانت بتفضل صفر. بنقراها تاني
  // أول ما الحالة تبقى «اتسلّم».
  useEffect(() => {
    if (basket?.status !== 'delivered' || day) return;
    courierDay().then(setDay).catch(() => undefined);
  }, [basket?.status, day]);

  // The chat is the one panel the order's own refresh does not cover, so it gets
  // its own subscription: a message from the customer shows up without a reload.
  useEffect(() => {
    if (!id) return;
    return watchChanges(
      `basket-chat-${id}`,
      [{ table: 'order_proof_messages', filter: `order_id=eq.${id}` }],
      () => load(),
    );
  }, [id, load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function act(key: string, run: () => Promise<void>, after?: () => void) {
    setBusy(key);
    setError(null);
    try {
      await run();
      after?.();
      await load();
    } catch (caught) {
      // كل دوسة في السلة ليها اسم، والتقرير بياخد الاسم ده عشان نعرف هو كان
      // بيحاول يعمل إيه: يستلم، يسلم، يقبض، أو يرفض.
      reportHandled(`courier ${key}`, caught);
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  /**
   * «خد السلة»: الرفض مش عطل، فبيتقال بالعربي جنب الزرار نفسه ويفضل ظاهر
   * ٩ ثواني، والزرار بيرجع قابل للدوس. قبل كده كان بيروح في سطر فوق خالص
   * برسالة عامة، والمندوب كان بيدوس تاني وتالت وهو مش فاهم.
   */
  async function claimNow() {
    if (!basket) return;
    setBusy('claim');
    setError(null);
    setClaimRefusal(null);
    try {
      await claimBasket(basket.order_id);
      await load();
    } catch (caught) {
      reportHandled('courier claim', caught);
      setClaimRefusal(claimRefusalArabic((caught as Error).message));
      setTimeout(() => setClaimRefusal(null), 9000);
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading />;
  if (!basket) {
    return (
      <Screen header={<AppBar onBack={() => router.replace('/courier')} />}>
        <Note tone="danger">{error ?? t('basketGone')}</Note>
      </Screen>
    );
  }

  const stops = basket.shops;
  const trip = day?.trips.find((item) => item.order_id === basket.order_id) ?? null;
  // كلمة الصورة للسلة: نوع المحل لو واحد، و«الطلب» لو السلة فيها أكتر من نوع.
  const photoKind = photoThingForShops(stops.map((stop) => kinds[stop.shop_id] ?? null));
  const photoWord = t(photoWordKey(photoKind));
  const dropped = basket.dropped_stops ?? [];
  const picked = stops.filter((stop) => stop.picked_up_at).length;
  const allPicked = stops.length > 0 && picked === stops.length;
  const currentStop = stops.find((stop) => !stop.picked_up_at) ?? null;
  // Cash is per stop: only a shop he already picked up can have been paid, and
  // collecting for one shop must never mark a shop he has not reached yet.
  const cashStops = stops.filter((stop) => stop.payment_method === 'cash' && stop.picked_up_at);
  const cashOpen = cashStops.filter((stop) => stop.payment_status !== 'cash_collected');
  const cashToCollect = cashOpen.reduce((sum, stop) => sum + stop.subtotal_cents, 0);
  const cashCollected = cashStops.length > 0 && cashOpen.length === 0;
  // فلوسه وفلوس المحل في سطر واحد: المندوب واقف على باب ومحتاج يعرف الكاش
  // اللي في إيده لمين من غير ما يجمع بنفسه.
  const shopCashInHand = stops
    .filter((stop) => stop.payment_status === 'cash_collected')
    .reduce((sum, stop) => sum + stop.subtotal_cents, 0);
  const feeInHand = feeTaken ? basket.delivery_fee_cents : 0;
  const walletWaiting = stops.filter(
    (stop) => stop.payment_method === 'wallet' && stop.payment_status !== 'transfer_confirmed',
  );
  const canDeliver = basket.status === 'delivering';
  // The server refuses to close a trip with the fee unrecorded or a cash stop
  // uncollected (DELIVERY_FEE_NOT_RECORDED / PAYMENT_NOT_CLOSED). QA hit that at
  // the door, with the code typed and the food already handed over. The button
  // now waits for the money step and says which one is missing.
  const feeOpen = basket.mine && feeTaken === false && basket.delivery_fee_cents > 0;
  const cashMissing = cashOpen.length > 0;
  // سطر واحد بيقول اللي خلص واللي جاي، عشان الخطوة المخبية تفضل مسمّاة.
  const doneSteps: string[] = [];
  if (!cashMissing) doneSteps.push('كاش المحل');
  if (feeTaken) doneSteps.push('أجرة التوصيل');
  const stepLine = `${doneSteps.length > 0 ? `خلصت: ${doneSteps.join(' · ')}` : 'لسه ما بدأتش'} — جاي: ${
    cashMissing ? 'كاش المحل' : feeOpen ? 'أجرة التوصيل' : 'الكود والتسليم'
  }`;
  const moneyBlocker: 'fee' | 'cash' | null = feeOpen ? 'fee' : cashOpen.length > 0 ? 'cash' : null;
  // سبب واحد واضح للدوسة اللي مش هتعدّي، بيتكتب جنب الزرار مش في حتة تانية.
  // السيرفر بيطلب الاتنين مع بعض: أجرة التوصيل متسجلة، وكاش كل محطة
  // cash_collected. السطر بيسمّي كل اللي ناقص بالترتيب، مش أول واحد بس.
  const missingBeforeDelivery: string[] = [];
  if (feeOpen) missingBeforeDelivery.push(`أجرة التوصيل ${egp(basket.delivery_fee_cents)}`);
  if (cashOpen.length > 0) missingBeforeDelivery.push(`كاش المحل ${egp(cashToCollect)}`);
  const deliverBlocked: string | null =
    code.length !== 4
      ? 'اكتب الأربع أرقام اللي مع العميل. هو شايفهم على شاشة الطلب.'
      : missingBeforeDelivery.length > 0
        ? `لسه ما اتسجلش: ${missingBeforeDelivery.join(' و')}. دوس الزرار بتاع كل واحد فوق، وبعدها سلّم.`
        : null;

  // الزرار اللي بيمشّي الشغل كان بيتوه تحت كارت العميل والشات، فالمندوب لازم
  // ينزل بالصفحة عشان يلاقيه. دلوقتي الزرار اللي هو الخطوة الجاية للسلة دي
  // مثبّت تحت الشاشة: خد السلة لو لسه مش بتاعته، والاستلام لو فيه محطة جاهزة.
  // الزرار الأصلي في الكارت فاضل زي ما هو.
  const nextPickup = basket.mine
    ? stops.find(
        (stop) =>
          !stop.picked_up_at &&
          (stop.status === 'ready' ||
            ((basket.kind === 'parcel' || basket.kind === 'buy_for_me') && stop.status === 'accepted')),
      ) ?? null
    : null;

  const pinned = !basket.mine
    ? {
        key: 'claim',
        label: t('takeBasket', { amount: egp(basket.delivery_fee_cents) }),
        busy: busy === 'claim',
        onPress: () => claimNow(),
      }
    : nextPickup
      ? {
          key: nextPickup.order_shop_id,
          label:
            nextPickup.payment_method === 'cash'
              ? basket.kind === 'shop'
                ? t('pickedUpPaidShop', { amount: egp(nextPickup.subtotal_cents) })
                : nextPickup.subtotal_cents > 0
                  ? t('pickedUpPaid', { amount: egp(nextPickup.subtotal_cents) })
                  : 'استلمت الطرد'
              : t('pickedUp'),
          busy: busy === nextPickup.order_shop_id,
          onPress: () => act(nextPickup.order_shop_id, () => pickupStop(nextPickup.order_shop_id)),
        }
      : null;

  return (
    <Screen
      header={<AppBar title={t('basket')} onBack={() => router.replace('/courier')} />}
      footer={
        pinned ? (
          <View style={{ gap: 6 }}>
            {claimRefusal ? <Note tone="danger">{claimRefusal}</Note> : null}
            <Btn label={pinned.label} busy={pinned.busy} onPress={pinned.onPress} />
          </View>
        ) : undefined
      }>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <H1>{`\u2066#${basket.code}\u2069`}</H1>
        <Badge
          label={basket.mine ? courierOrderWord(basket.status) : t('waitingForCourier')}
          tone={basket.mine ? 'warn' : 'ok'}
        />
      </View>
      {error ? <Note tone="danger">{error}</Note> : null}

      {/* محل شال نفسه من السلة وهو ماسكها: لازم يعرف مين، وبالسبب اللي من
          القايمة المقفولة مش بنص المحل. ولو السلة فضيت، الجملة مختلفة خالص:
          دي مش «محل واحد شال نفسه»، دي الطلب كله رجع. */}
      {dropped.length > 0 ? (
        <Card>
          <H2 style={text}>{stops.length === 0 ? 'الطلب رجع للناس' : 'محل شال نفسه من السلة'}</H2>
          {dropped.map((stop) => (
            <View key={stop.order_shop_id} style={{ gap: 2 }}>
              <Row label={stop.name} value={customerSafeShopReason(stop.reason)} />
            </View>
          ))}
          <P muted style={text}>
            {stops.length === 0
              ? 'مفيش حاجة فاضلة في السلة، فالطلب رجع للناس ومش محتاج تعمل حاجة.'
              : `فاضل ${stops.length} ${stops.length === 1 ? 'محل' : 'محلات'} في السلة، والشغل ماشي عليها.`}
          </P>
        </Card>
      ) : null}

      {/* التذكير على شاشة المندوب نفسها، مش عمود في الداتابيز. الرقم من
          delivering_since (المرساة الثابتة) عن طريق courier_basket. */}
      {basket.mine && Number(basket.delay_minutes ?? 0) >= 25 ? (
        <Note tone="danger">
          {`الطلب معاك بقاله ${basket.delay_minutes} دقيقة. العميل مستني — حدّث الحالة أو كلّمه.`}
        </Note>
      ) : null}

      <Card>
        <H2 style={text}>{t('dropoff')}</H2>
        {allPicked || basket.status === 'delivering' ? (
          <StopActions lat={basket.dropoff.lat} lng={basket.dropoff.lng} phone={customer?.phone ?? null} label="افتح موقع العميل" />
        ) : null}
        <P>{basket.dropoff.address}</P>
        {basket.dropoff.notes ? <P muted>{basket.dropoff.notes}</P> : null}
        {customer?.name || customer?.phone ? (
          <PhoneLink phone={customer?.phone ?? null} label={customer?.name ?? t('customerWord')} />
        ) : null}
        <Divider />
        {/* «0.01 كم» على شاشة المندوب بتبان كأن الرقم مكسور وهو واقف على النقطة.
            تحت ٥٠ متر بنقول الحقيقة بالكلام بدل الرقم. */}
        <Row
          label={t('pickups')}
          value={
            Number(basket.straight_km) < 0.05
              ? 'إنت عند نقطة الاستلام'
              : `${stops.length} · ${km(basket.straight_km)}`
          }
        />
        <Row label={t('youEarn')} value={egp(basket.delivery_fee_cents)} strong />
        <Row
          label={t('payment')}
          value={
            basket.payment_mode === 'cash'
              ? t('cashYouPayShops', { amount: egp(basket.cash_basket_cents) })
              : t('transfersCustomerPays')
          }
        />
        {/* A parcel has no payment choice to make, so the line would only say
            "not chosen yet" and read like the courier is waiting on someone. */}
        {basket.kind !== 'parcel' ? (
          <Row
            label={t('courierPayChoice')}
            value={
              basket.payment_mode === 'cash'
                ? payChoice === 'wallet'
                  ? // العميل حوّل تمن الطلب للمحل على رقمه، فالمندوب بياخد أجرة
                    // التوصيل بس. من غير السطر ده كان بيقرا «كاش» وبيطلب الإجمالي.
                    `العميل حوّل تمن الطلب للمحل — استلم أجرة التوصيل بس (${egp(basket.delivery_fee_cents)})`
                  : t('cashToCourier')
                : payChoice === 'wallet'
                  ? t('payChoiceWallet')
                  : payChoice === 'card'
                    ? t('payChoiceCard')
                    : t('payChoiceNone')
            }
          />
        ) : null}
      </Card>

      <H2 style={text}>{t('pickupsInOrder')}</H2>
      {(allPicked ? stops : currentStop ? [currentStop] : []).map((stop) => (
        <Card key={stop.order_shop_id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <H2>
              {stop.position}. {stop.name}
            </H2>
            <Badge
              label={stop.picked_up_at ? t('pickedUp') : shopStatus(stop.status)}
              tone={stop.picked_up_at ? 'ok' : stop.status === 'ready' ? 'warn' : 'chip'}
            />
          </View>
          {stop.picked_up_at ? null : (
            <StopActions lat={stop.lat} lng={stop.lng} phone={stop.phone ?? null} label="افتح موقع الاستلام" />
          )}
          {basket.kind === 'parcel' && basket.parcel_description ? (
            <P muted>{`وصف الطرد: ${basket.parcel_description}`}</P>
          ) : null}
          <P muted>{stop.address}</P>
          {stop.phone ? <P muted>{`${t('shopPhone')}: ${stop.phone}`}</P> : null}
          <Divider />
          {stop.items.map((item, index) => (
            <Row key={`${stop.order_shop_id}-${index}`} label={`${item.quantity} × ${item.name}`} value={egp(item.line_total_cents)} />
          ))}
          <Divider />
          <Row label={t('subtotal')} value={egp(stop.subtotal_cents)} strong />
          <Row
            label={t('payment')}
            value={
              stop.payment_method === 'wallet'
                ? `Transfer${stop.wallet_number ? ` → ${stop.wallet_number}` : ''} · ${paidLabel(stop, t)}`
                : `${paidLabel(stop, t)} · ${egp(stop.subtotal_cents)}`
            }
          />
          {basket.mine && stop.picked_up_at && stop.payment_method === 'cash' && stop.payment_status !== 'cash_collected' ? (
            <Btn
              label={t('collectThisStop', { amount: egp(stop.subtotal_cents) })}
              // لما كارت التسليم بيبقى فيه نفس الخطوة كأساسية، الزرار هنا
              // بيفضل موجود (مش بيتخبى) بس ثانوي، عشان ما يتنافسوش.
              kind={canDeliver && cashMissing ? 'secondary' : 'ok'}
              small
              busy={busy === `collect:${stop.order_shop_id}`}
              onPress={() => act(`collect:${stop.order_shop_id}`, () => collectCashStop(stop.order_shop_id))}
            />
          ) : null}
          {basket.mine && stop.picked_up_at && stop.payment_method === 'cash' && stop.payment_status === 'cash_collected' ? (
            <Badge label={t('collectedThisStop')} tone="ok" />
          ) : null}
          {basket.mine && !stop.picked_up_at && basket.kind === 'parcel' && !basket.parcel_photo_path ? (
            <Btn
              label="صوّر الطرد"
              busy={busy === 'photo'}
              onPress={() =>
                act('photo', async () => {
                  const file = await pickImageFile();
                  if (!file) return;
                  const path = await proofUpload(basket.order_id, file);
                  await parcelSetPhoto(stop.order_shop_id, path);
                })
              }
            />
          ) : null}
          {basket.mine && !stop.picked_up_at && basket.kind === 'parcel' && basket.parcel_photo_path ? (
            <>
              <Badge label="صورة الطرد اتاخدت" tone="ok" />
              {basket.parcel_confirmed_at ? (
                <Badge label="الطرد مطابق للوصف" tone="ok" />
              ) : (
                <Btn
                  label="الطرد مطابق للوصف"
                  busy={busy === 'match'}
                 
                  onPress={() => act('match', () => parcelConfirmMatch(stop.order_shop_id))}
                />
              )}
            </>
          ) : null}
          {basket.mine && !stop.picked_up_at && basket.kind === 'parcel' ? (
            <>
              <Divider />
              {/* العميل هيقرا السبب، فبيختار من قايمة بدل ما يكتب كلام حر. */}
              <P muted style={text}>العميل هيقرا السبب ده على شاشته:</P>
              <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
                {PARCEL_REFUSE_REASONS.map((line) => (
                  <Btn
                    key={line}
                    small
                    kind={refuseReason === line ? 'primary' : 'secondary'}
                    label={line}
                    onPress={() => setRefuseReason(line)}
                  />
                ))}
              </View>
              <Btn
                label="ارفض الطرد"
                kind="danger"
                busy={busy === 'refuse'}
                disabled={refuseReason.trim().length === 0}
                onPress={() => act('refuse', () => parcelRefuse(stop.order_shop_id, refuseReason.trim()))}
              />
            </>
          ) : null}
          {basket.mine && !stop.picked_up_at && stop.status !== 'ready' && basket.kind === 'shop' ? (
            <Note tone="warn">{t('stopNotReady')}</Note>
          ) : null}
          {/* سيب الطلب: مندوب العجلة بتاعته باظت أو المحل مقفول، لازم يقدر
              يرجّعه بدل ما يفضل معلق على دماغه لحد ما الإدارة تلغي بإيدها. */}
          {COURIER_RELEASE_ENABLED && basket.mine && !stop.picked_up_at ? (
            <>
              <Divider />
              {releasing ? (
                <View style={{ gap: 8 }}>
                  <P muted style={text}>إيه اللي حصل؟ السبب بيتسجل للإدارة، والعميل ما بيتقالهوش حاجة لحد ما مندوب تاني ياخد الطلب.</P>
                  <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
                    {COURIER_RELEASE_REASONS.map((line) => (
                      <Btn
                        key={line}
                        small
                        kind={releaseReason === line ? 'primary' : 'secondary'}
                        label={line}
                        onPress={() => setReleaseReason(line)}
                      />
                    ))}
                  </View>
                  <Btn
                    label="سيب الطلب"
                    kind="danger"
                    busy={busy === 'release'}
                    disabled={!releaseReason}
                    onPress={() =>
                      act('release', async () => {
                        await releaseBasket(basket.order_id, releaseReason);
                        router.replace('/courier' as never);
                      })
                    }
                  />
                  <Btn label="لا، هكممّل" kind="ghost" small onPress={() => setReleasing(false)} />
                </View>
              ) : (
                <Btn label="مش قادر أكممّل، سيب الطلب" kind="ghost" small onPress={() => setReleasing(true)} />
              )}
            </>
          ) : null}
          {basket.mine && !stop.picked_up_at && (stop.status === 'ready' || ((basket.kind === 'parcel' || basket.kind === 'buy_for_me') && stop.status === 'accepted')) ? (
            <Btn
              label={
                stop.payment_method === 'cash'
                  ? basket.kind === 'shop'
                    ? t('pickedUpPaidShop', { amount: egp(stop.subtotal_cents) })
                    : t('pickedUpPaid', { amount: egp(stop.subtotal_cents) })
                  : t('pickedUp')
              }
              busy={busy === stop.order_shop_id}
              onPress={() => act(stop.order_shop_id, () => pickupStop(stop.order_shop_id))}
            />
          ) : null}
        </Card>
      ))}

      {/* «مش قادر أوصل» بعد الاستلام: قبل كده كان فيه «سيب الطلب» بس وده بيشتغل
          قبل الاستلام فقط. مندوب شايل الأكل ومش عارف يوصل كان مالوش أي مخرج غير
          إنه يستنى الإدارة. ده بيسجّل السبب، ويحوّل الطلب لـfailed، ويرجّعه
          لشاشته — والأوبس بتشوفه في «محتاج تدخّل» وتقرر. */}
      {basket.mine && stops.some((stop) => stop.picked_up_at) && !['delivered', 'cancelled', 'failed'].includes(basket.status) ? (
        <Card>
          <H2>مش قادر أوصل؟</H2>
          <P muted style={text}>
            السبب بيتسجل للإدارة، والطلب بيروحلها عشان تقرر — مش بيتلغي لوحده. الفلوس اللي في إيدك بتتحسب زي ما هي.
            ولو معاك كاش العميل، الطلب بيفضل معاك والحالة ما بتتغيّرش لحد ما الأوبس تقرر — عشان كده مش بيتقفل من هنا.
          </P>
          <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
            {FAIL_REASONS.map((line) => (
              <Btn
                key={line}
                small
                kind={failReason === line ? 'primary' : 'secondary'}
                label={line}
                onPress={() => setFailReason(line)}
              />
            ))}
          </View>
          <View style={{ gap: 6 }}>
            <Btn
              label={foodPhoto ? t('photoSavedSwap', { w: photoWord }) : t(photoButtonKey(photoKind))}
              kind={foodPhoto ? 'secondary' : 'primary'}
              busy={busy === 'photo'}
              onPress={() =>
                act('photo', async () => {
                  const picked = await pickImage();
                  if (!picked || !picked.file) return;
                  const path = await proofUpload(basket.order_id, picked.file);
                  await cantReachPhoto(basket.order_id, path);
                  setFoodPhoto(path);
                })
              }
            />
            <P muted style={text}>
              {foodPhoto
                ? 'الصورة اتسجلت على الطلب. الإدارة بتشوفها قبل ما تقرر.'
                : t('photoWhyDebt', { w: photoWord })}
            </P>
          </View>
          <Btn
            label="بلّغ إنك مش قادر تكمّل"
            kind="danger"
            busy={busy === 'fail'}
            disabled={!failReason || !foodPhoto}
            onPress={() =>
              act('fail', async () => {
                // ده مش إلغاء: الحالة تفضل زي ما هي، والأوبس بتقرر.
                if (!failReason) return;
                await cantReach(basket.order_id, failReason);
                router.replace('/courier' as never);
              })
            }
          />
        </Card>
      ) : null}

      {basket.mine && bill ? <BillCard bill={bill} /> : null}

      {basket.mine ? (
        <Card>
          <ProofThread title={t('chatTitle')} messages={chat} />
          <Field label={t('chatMessageLabel')} value={chatText} onChangeText={setChatText} />
          <Btn
            label={t('proofSend')}
            kind="ghost"
            busy={busy === 'chat'}
            disabled={chatText.trim().length === 0 || !stops.length}
            onPress={() =>
              act('chat', async () => {
                await orderProofAdd(stops[0].order_shop_id, chatText.trim(), null);
                setChatText('');
                setChat(await orderProofThread(basket.order_id).catch(() => []));
              })
            }
          />
        </Card>
      ) : null}

      {basket.mine && basket.status === 'delivered' ? (
        <Card>
          <H2 style={text}>المشوار اتقفل</H2>
          {trip ? <Row label="وقت التسليم" value={dayTime(trip.delivered_at)} /> : null}
          {trip ? (
            <Row label="أجرك على المشوار" value={egp(trip.fee_cents)} strong />
          ) : (
            <Row label="أجرة التوصيل" value={egp(basket.delivery_fee_cents)} strong />
          )}
          {feeTaken === null ? null : (
            <Row label="التحصيل" value={feeTaken ? 'اتحصّلت' : 'لسه ما اتحصّلتش'} />
          )}
          {trip && !trip.fee_recorded ? (
            <Note tone="warn">الأجرة لسه ما اتسجلتش في حسابك. الإدارة شايفاها.</Note>
          ) : null}
          {day && day.trips_count > 0 ? (
            <>
              <Divider />
              <Row label="مشاوير النهاردة" value={String(day.trips_count)} />
              <Row label="صافي النهاردة" value={egp(day.earning_cents)} />
              {Number(day.cash_in_hand_cents) > 0 ? (
                <Row label="كاش في إيدك" value={egp(Number(day.cash_in_hand_cents))} />
              ) : null}
            </>
          ) : null}
        </Card>
      ) : null}

      {basket.mine && basket.status === 'delivered' && customerId ? (
        <Card>
          <RatingCard
            title={t('rateCustomerTitle')}
            body={t('rateCustomerBodyCourier')}
            thanks={(stars) => t('rateCustomerThanks', { stars: String(stars) })}
            current={customerRating[basket.order_id] ?? null}
            onSubmit={async (stars, note) => {
              await rateCustomer(basket.order_id, customerId, 'courier', null, stars, note);
              setCustomerRating((prev) => ({ ...prev, [basket.order_id]: stars }));
            }}
          />
        </Card>
      ) : null}

      <Card>
        <H2 style={text}>{t('moneyTitle')}</H2>
        {/* تأكيد البلاغ في أول الكارت: الزرارين بيختفوا بعد الدوس، ولو التأكيد
            فضل في آخر الكارت (زي ما كان) المندوب الواقف على الباب مش بيشوفه
            وبيحس إن مفيش حاجة حصلت. */}
        {helpSent ? (
          <Note tone="warn">
            {helpSent === 'pay'
              ? 'بلغنا الإدارة إن العميل مش راضي يدفع. الطلب اتعلّم لهم، وحد من الفريق هيشوفه ويجيلك هنا. لو الطلب اتلغى، المنصة بتتحمل اللي دفعته للمحل وأجرتك.'
              : 'بلغنا الإدارة إن العميل مش راضي يدّي الكود. الطلب اتعلّم لهم، وحد من الفريق هيشوفه ويجيلك هنا. متسيبش الطلب غير لما حد يرد عليك.'}
          </Note>
        ) : null}
        <Row label={t('items')} value={egp(basket.basket_total_cents)} />
        {/* أجرة التوصيل سطر واحد بس: كانت مكتوبة مرتين بلافتين مختلفين،
            فبتبان كأنها فلوسين أو خصم مكرر. */}
        <Row
          label={t('deliveryYours')}
          value={feeTaken ? `${egp(basket.delivery_fee_cents)} · ${t('collectedLabel')}` : egp(basket.delivery_fee_cents)}
        />
        {debtShare > 0 ? (
          <Row label="تحصيل دين عميل" value={egp(debtShare)} />
        ) : null}
        <Divider />
        <Row
          label={t('customerPays')}
          value={egp(basket.total_cents + debtShare)}
          strong
        />
        {debtShare > 0 ? (
          <Note>
            المبلغ ده مش من الطلب: دين قديم على العميل، بيتحصل كاش مع التوصيل. نصيب المندوب الأصلي منه
            بيتسجل «مستحق — هيتحول لمحفظته ١ مارس».
          </Note>
        ) : null}
        <Row label={t('collectedFromCustomer')} value={cashCollected ? t('yes') : t('notYet')} />
        {walletWaiting.length > 0 ? (
          <Note>
            {walletWaiting.length === 1 ? t('walletWaitingOne') : t('walletWaitingMany', { n: walletWaiting.length })}
          </Note>
        ) : null}
        {basket.mine &&
        feeTaken === false &&
        basket.delivery_fee_cents > 0 &&
        (basket.status === 'picking_up' || basket.status === 'delivering') ? (
          <Btn
            label={t('collectDeliveryFee', { amount: egp(basket.delivery_fee_cents) })}
            kind="ok"
            busy={busy === 'fee'}
            onPress={() => act('fee', () => collectDeliveryFee(basket.order_id))}
          />
        ) : null}
        {/* زرار التحصيل بيظهر بس لما فيه فلوس تتحصّل. الطرد المتدفوع أونلاين
            كاشه ٠، وكان الزرار بيظهر ويكتب في الداتا «اتحصّل ٠» من غير أي
            لازمة — والدوسة عليه كانت بتلخبط المندوب إن الطلب خلص. */}
        {basket.mine && debtShare > 0 && (basket.status === 'picking_up' || basket.status === 'delivering') ? (
          <Btn
            label={`استلمت تحصيل الدين (${egp(debtShare)})`}
            kind="ok"
            busy={busy === 'debt'}
            onPress={() => act('debt', async () => { await collectDebt(basket.order_id); })}
          />
        ) : null}
        {basket.mine && cashOpen.length > 0 && cashToCollect > 0 ? (
          <Btn
            label={t('collectedAmount', { amount: egp(cashToCollect) })}
            kind="ok"
            busy={busy === 'collect'}
            onPress={() => act('collect', () => collectCash(basket.order_id))}
          />
        ) : null}
      </Card>

      {/* الزرار المثبّت تحت الشاشة موجود دايمًا لما السلة مش بتاعتك، فالكارت
          ما يعرضش نفس الزرار تاني — الشاشة كانت بترندر «خد السلة» مرتين تحت
          بعض (تقرير الـQA على ٠٫٤٨٩). */}
      {!basket.mine && !pinned ? (
        <View style={{ gap: 8 }}>
          {claimRefusal ? <Note tone="danger">{claimRefusal}</Note> : null}
          <Btn
            label={t('takeBasket', { amount: egp(basket.delivery_fee_cents) })}
            busy={busy === 'claim'}
            onPress={() => claimNow()}
          />
          <Btn
            label={t('notThisOne')}
            kind="ghost"
            busy={busy === 'reject'}
            onPress={() => act('reject', () => rejectBasket(basket.order_id), () => router.replace('/courier'))}
          />
        </View>
      ) : null}

      {basket.mine && (shopCashInHand > 0 || feeInHand > 0) ? (
        <Card>
          <H2 style={text}>{'الفلوس اللي في إيدك'}</H2>
          {/* الكارت ده والملاحظة اللي تحت لازم يقولوا نفس الكلام: لو كاش المحل
              لسه ما اتحصّلش، الكارت بيقول «لسه هتحصّله» مش «٠ بيتسلّم». */}
          {cashToCollect > 0 ? (
            <Row label="كاش المحل — لسه هتحصّله من العميل" value={egp(cashToCollect)} />
          ) : null}
          {shopCashInHand > 0 ? (
            <Row label="كاش المحل — في إيدك، بيتسلّم للمحل" value={egp(shopCashInHand)} />
          ) : null}
          <Row label="أجرة التوصيل — بتاعتك" value={feeInHand > 0 ? egp(feeInHand) : `${egp(basket.delivery_fee_cents)} (لسه)`} />
          <Row label="الإجمالي في إيدك" value={egp(shopCashInHand + feeInHand)} strong />
        </Card>
      ) : null}

      {basket.mine ? (
        <Card>
          <H2 style={text}>{t('handOver')}</H2>
          <P muted>
            {t('pickupsDone', { a: picked, b: stops.length })}
          </P>
          {!canDeliver ? (
            <Note>{t('pickupAllFirst')}</Note>
          ) : (
            <>
              {/* قاعدة صاحب المشروع: مفيش زرارين بيتنافسوا على نفس الدوسة.
                  خطوة واحدة ظاهرة في المرة، واللي بعدها مكتوب باسمها، واللي خلص
                  بيفضل ظاهر إنه خلص. الاستثناء الوحيد: كاش المحل والأجرة
                  الاتنين مسموحين في أي ترتيب، فالتاني بيفضل موجود كزرار ثانوي
                  — مش بيتخبى، بس مش بيتنافس. */}
              <P muted style={text}>{stepLine}</P>
              {cashMissing ? (
                <Btn
                  label={t('collectThisStop', { amount: egp(cashToCollect) })}
                  kind="primary"
                  busy={busy === `collect:${cashOpen[0]?.order_shop_id}`}
                  onPress={() => act(`collect:${cashOpen[0].order_shop_id}`, () => collectCashStop(cashOpen[0].order_shop_id))}
                />
              ) : null}
              {feeOpen ? (
                <Btn
                  label={t('collectDeliveryFee', { amount: egp(basket.delivery_fee_cents) })}
                  kind={cashMissing ? 'secondary' : 'primary'}
                  small={cashMissing}
                  busy={busy === 'fee'}
                  onPress={() => act('fee', () => collectDeliveryFee(basket.order_id))}
                />
              ) : null}
              {/* الكود والتسليم هما مسار الإغلاق الوحيد — لكل نوع طلب.
                  قبل كده كانوا بيختفوا ورا خطوة الفلوس، فمندوب الطرد ما شافش
                  «سلّمت» ولا خانة الكود خالص، والطلب فضل مفتوح. دلوقتي
                  بيظهروا على طول، والناقص بيتسمّى في السطر اللي تحتهم. */}
              <Field
                label={t('deliveryCode')}
                value={code}
                onChangeText={(text) => setCode(text.replace(/[^0-9]/g, '').slice(0, 4))}
                keyboardType="number-pad"
                placeholder={t('fourDigits')}
              />
              {deliverBlocked ? (
                <Note tone={nudge > 0 ? 'danger' : 'warn'}>
                  {nudge > 0 ? `مش هينفع تسلّم دلوقتي. ${deliverBlocked}` : deliverBlocked}
                </Note>
              ) : null}
              {/* مفيش زرار بيسكت: لو الدوسة مش هتعدّي، الزرار نفسه بيقول الناقص،
                  وكل دوسة بتغيّر حاجة على الشاشة (السطر بيبقى أحمر ومقدّم بكلمة
                  «مش هينفع تسلّم دلوقتي»). قبل كده كان الدوسة بتزوّد رقم مش باين
                  والواجهة ما بتتغيّرش خالص، فالـQA داس مرتين وشاف صفر رد. */}
              <Btn
                label={
                  deliverBlocked
                    ? missingBeforeDelivery.length > 0
                      ? `مش هينفع — ناقص: ${missingBeforeDelivery.join(' و')}`
                      : 'اكتب كود العميل (٤ أرقام)'
                    : t('delivered')
                }
                busy={busy === 'deliver'}
                onPress={() => {
                  if (deliverBlocked) {
                    setNudge((n) => n + 1);
                    return;
                  }
                  act('deliver', () => deliverBasket(basket.order_id, code));
                }}
              />
              {/* مخارج الطوارئ دايمًا موجودة، في أي مرحلة، ومش بتتنافس على
                  نفس الدوسة مع الخطوة الأساسية. */}
              {helpSent ? null : (
                <>
                  <P muted style={text}>{'مش قادر تخلّص؟ بلّغ الإدارة وهي هتتابع معاك.'}</P>
                  <Btn
                    label="العميل مش راضي يدفع — بلّغ الإدارة"
                    kind="secondary"
                    small
                    busy={busy === 'help-pay'}
                    onPress={() => act('help-pay', async () => {
                      await flagDeliveryProblem(basket.order_id, 'customer_wont_pay');
                      setHelpSent('pay');
                    })}
                  />
                  <Btn
                    label="العميل مش راضي يدّي الكود — بلّغ الإدارة"
                    kind="secondary"
                    small
                    busy={busy === 'help-code'}
                    onPress={() => act('help-code', async () => {
                      await flagDeliveryProblem(basket.order_id, 'customer_wont_give_code');
                      setHelpSent('code');
                    })}
                  />
                </>
              )}
            </>
          )}
        </Card>
      ) : null}
    </Screen>
  );
}
