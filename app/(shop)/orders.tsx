import { Fragment, useCallback, useEffect, useState, useRef } from 'react';
import { ScrollView, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, Divider, Field, H1, H2, Loading, Note, P, Row, Screen } from '../../src/components/ui';
import { HelpLink } from '../../src/components/HelpLink';
import { dayTime, egp, ORDER_STATUS, SHOP_STATUS, orderCode } from '../../src/lib/format';
import { useI18n } from '../../src/lib/i18n';
import { sinceLabel } from '../../src/lib/location';
import { readableDbError } from '../../src/lib/messages';
import { withDeadline } from '../../src/lib/memo';
import { reportHandled, reported } from '../../src/lib/errorReport';
import {
  cancelReasonArabic,
  confirmTransfer,
  orderShopPayment,
  shopCustomerContacts,
  shopOrderShops,
  shopRefuseReturn,
  shopTransition,
  type OrderShop,
  type OrderShopPayment,
} from '../../src/lib/orders';
import { confirmTransfer as confirmBookingTransfer } from '../../src/lib/booking';
import { BillCard } from '../../src/components/Bill';
import { orderBills, type Bill } from '../../src/lib/bill';
import { PhoneLink } from '../../src/components/PhoneLink';
import { ProofThread } from '../../src/components/ProofThread';
import { orderProofAdd, orderProofThread, type ProofMessage } from '../../src/lib/proof';
import { supabase } from '../../src/lib/supabase';
import { currentUserId, myShopPermissions, myShops, shopDay, type MyShopPermissions, type Shop, type ShopDay } from '../../src/lib/shops';
import { RoleTabs } from '../../src/components/RoleTabs';
import { useAuth } from '../../src/lib/auth';
import { NudgeCard } from '../../src/components/NudgeCard';
import { color, space } from '../../src/design/tokens';
import { myCustomerRatings, rateCustomer } from '../../src/lib/ratings';
import { RatingCard } from '../../src/components/RatingCard';

const ACTIVE = ['pending', 'accepted', 'preparing', 'ready'];

/**
 * كل نداء لسيرفر بياخد اتصال. لو اللوحة رمت ٤٠ نداء مرة واحدة، ده بيسحب من
 * مسبح الاتصالات (٦٠ اتصال للسيرفر كله) وممكن يوقّف الـ API لباقي الناس.
 * بنمشي على ٤ في المرة بدل ما نفتح كل حاجة مع بعض.
 */
async function inBatches<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(work));
  }
}

export default function ShopOrders() {
  const { profile } = useAuth();
  const router = useRouter();
  const { t, text, row: dirRow, shopStatus, status } = useI18n();
  const [shop, setShop] = useState<Shop | null>(null);
  // بائع «حاجات من البيت» مش بيحضّر: الزرار بيقول «تجهيز» مش «تحضير».
  const goods = shop?.seller_kind === 'home_goods';
  const [rows, setRows] = useState<OrderShop[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // تأكيد الرفض بياخد دوسة تانية: إقرار مش دوسة عابرة.
  const [refuseFor, setRefuseFor] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [contacts, setContacts] = useState<Record<string, { name: string | null; phone: string | null }>>({});
  const [payments, setPayments] = useState<Record<string, OrderShopPayment>>({});
  const [threads, setThreads] = useState<Record<string, ProofMessage[]>>({});
  const [reply, setReply] = useState('');
  const [bills, setBills] = useState<Record<string, Bill | null>>({});
  const [customerRatings, setCustomerRatings] = useState<Record<string, number>>({});
  const [day, setDay] = useState<ShopDay | null>(null);
  const [stateTab, setStateTab] = useState<'new' | 'prep' | 'ready' | 'waiting' | 'onway'>('new');
  // ساعة الشاشة: العدّاد لازم ينزل لوحده. من غيرها الرقم بيفضل زي ما هو لحد
  // ما الشاشة تعمل تحديث، وصاحب المحل بيحسب على رقم غلط.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const TAB_LABEL: Record<'new' | 'prep' | 'ready' | 'waiting' | 'onway', string> = {
    new: 'جديد',
    prep: 'بيتجهز',
    // «جاهز» لوحدها كانت بتتقري غلط: التاب دي بتعد الأوردر اللي جاهز ومندوبه
    // اتسند، والتاب التانية بتعد الجاهز اللي لسه مستني. الاسمين بقوا بيقولوا كده.
    ready: 'جاهز ومندوب جاي',
    waiting: 'جاهز مستني مندوب',
    // الأوردر اللي المندوب خده مش «جاهز» خلاص: هو ماشي في الطريق. تاب لوحده
    // عشان صاحب المحل يشوفه من غير ما يدور في تاب تاني.
    onway: 'في الطريق',
  };
  const [meId, setMeId] = useState<string | null>(null);
  // صلاحية الأوردرات: العضو اللي مقفولة عليه بيشوف اللوحة فاضية، فلازم نقول له
  // السبب بدل «مفيش طلبات شغالة» وهي في الحقيقة مليانة.
  const [canSeeOrders, setCanSeeOrders] = useState(true);
  const [perms, setPerms] = useState<MyShopPermissions | null>(null);
  // كل كارت فشل: رسالة الخطأ + نفس الحركة اللي جرّبها، عشان يبعتها تاني بنفسه.
  const [failed, setFailed] = useState<Record<string, { message: string; target: string; note?: string }>>({});

  useEffect(() => {
    currentUserId().then(setMeId).catch(() => setMeId(null));
  }, []);

  // كاش لكل نداء بيتكرر مع كل تحديث للوحة: رقم العميل ما بيتغيرش، والفاتورة
  // بتتغير بس لما حالة الأوردر تتغير. من غير الكاش، اللوحة كانت بتضرب ٨٠ نداء
  // فاتورة و٦٨ نداء رقم في كل تحديث، والرقم بيكبر مع كل أوردر جديد.
  const contactsCache = useRef<Record<string, { name: string | null; phone: string | null }>>({});
  const billsCache = useRef<Record<string, { status: string; bill: Bill | null }>>({});

  const load = useCallback(async () => {
    try {
      setError(null);
      const shops = await myShops();
      const mine = shops[0] ?? null;
      setShop(mine);
      if (mine) {
        const minePerms = await myShopPermissions(mine.id).catch(() => null);
        setPerms(minePerms);
        setCanSeeOrders(minePerms ? minePerms.orders !== false : true);
      }
      const list = mine ? await shopOrderShops([mine.id]) : [];
      setRows(list);
      // اللوحة تبان أول ما الأوردرات توصل، والزيادات (اليوم والتقييمات والأرقام
      // والدفع والفاتورة) بتمشي مع بعض بعد كده بدل سلسلة نداء ورا نداء.
      setLoading(false);

      const delivered = list.filter((r) => r.orders?.status === 'delivered').map((r) => r.order_id);
      const orderIds = [...new Set(list.filter((r) => ACTIVE.includes(r.status)).map((r) => r.order_id))];
      const walletRows = list.filter((row) => row.payment_method === 'wallet');
      const proofOrderIds = [...new Set(walletRows.map((row) => row.order_id))];
      const liveOrderIds = orderIds;
      const statusOf = (orderId: string) => String(list.find((row) => row.order_id === orderId)?.orders?.status ?? '');
      const needContacts = orderIds.filter((orderId) => !contactsCache.current[orderId]);
      const needBills = liveOrderIds.filter((orderId) => {
        const cached = billsCache.current[orderId];
        return !cached || cached.status !== statusOf(orderId);
      });

      const paymentsTask = (async () => {
        const foundPayments: Record<string, OrderShopPayment> = {};
        await inBatches(walletRows, 4, async (row) => {
          const payment = await orderShopPayment(row.id).catch(() => null);
          if (payment) foundPayments[row.id] = payment;
        });
        return foundPayments;
      })();

      const threadsTask = (async () => {
        const foundThreads: Record<string, ProofMessage[]> = {};
        await inBatches(proofOrderIds, 4, async (orderId) => {
          foundThreads[orderId] = await orderProofThread(orderId).catch(() => []);
        });
        return foundThreads;
      })();

      const [dayValue, ratings, contactBatch, payments, threads, billBatch] = await Promise.all([
        mine ? shopDay(mine.id).catch(() => null) : Promise.resolve(null),
        myCustomerRatings(delivered, 'shop').catch(() => ({})),
        needContacts.length > 0 ? shopCustomerContacts(needContacts).catch(() => ({})) : Promise.resolve({}),
        paymentsTask,
        threadsTask,
        needBills.length > 0 ? orderBills(needBills).catch(() => ({})) : Promise.resolve({}),
      ]);

      setDay(dayValue);
      setCustomerRatings(ratings as Record<string, number>);

      // The customer's number, for the live orders only, so the shop can call
      // when an item runs out before it accepts.
      const found: Record<string, { name: string | null; phone: string | null }> = {};
      for (const [orderId, value] of Object.entries(contactBatch as Record<string, any>)) {
        if (value && !('error' in value)) contactsCache.current[orderId] = value;
      }
      for (const orderId of orderIds) {
        const cached = contactsCache.current[orderId];
        if (cached) found[orderId] = cached;
      }
      setContacts(found);
      setPayments(payments);
      setThreads(threads);

      // The bill for each live order on the board, the same one the customer sees.
      const foundBills: Record<string, Bill | null> = {};
      for (const [orderId, value] of Object.entries(billBatch as Record<string, any>)) {
        if (value && !('error' in value)) {
          billsCache.current[orderId] = { status: statusOf(orderId), bill: value as Bill };
        }
      }
      for (const orderId of liveOrderIds) {
        const cached = billsCache.current[orderId];
        foundBills[orderId] = cached ? cached.bill : null;
      }
      setBills(foundBills);
    } catch (caught) {
      setError(reported('shop orders load', caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // A new order lands on this screen without anyone pressing refresh: the shop
  // hears the order arrive while it is looking at the board.
  useEffect(() => {
    if (!shop) return;
    const channel = supabase
      .channel(`shop-orders-${shop.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'order_shops', filter: `shop_id=eq.${shop.id}` },
        () => {
          load();
        },
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        load();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_proof_messages' }, () => {
        load();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [shop, load]);

  async function move(row: OrderShop, target: string, note?: string) {
    setBusyId(row.id);
    setError(null);
    setFailed((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    try {
      // سقف زمني: القبول اللي بيعلّق بيسيب الكارت زي ما هو، وصاحب المحل بيفتكر
      // إنه قبل الأوردر. بعد ١٢ ثانية بنقول له إنها ما وصلتش ويدوس تاني.
      await withDeadline(shopTransition(row.id, target, note), 12000);
      setRejecting(null);
      setReason('');
      await load();
    } catch (caught) {
      const message = readableDbError((caught as Error).message);
      reportHandled(`order ${target}`, caught);
      setError(message);
      setFailed((prev) => ({ ...prev, [row.id]: { message, target, note } }));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmMoney(row: OrderShop) {
    setBusyId(`pay-${row.id}`);
    setError(null);
    try {
      await confirmTransfer(row.id);
      await load();
    } catch (caught) {
      reportHandled('shop transfer confirm', caught);
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <Loading label="بنجهّز لوحة الطلبات" />;

  // Ops can cancel an order while the shop still has the card on its board, so the
  // closed state is read from the order itself: no messages and no confirmation
  // once it is over.
  const orderLive = (row: OrderShop) => !['delivered', 'cancelled', 'failed'].includes(row.orders?.status ?? '');
  // An order ops cancelled is not live work for the shop: it leaves the live
  // list instead of sitting there with a start-preparing button on a dead order.
  const active = rows.filter((row) => ACTIVE.includes(row.status) && orderLive(row));
  const done = rows.filter((row) => !active.includes(row));

  const ON_WAY = ['assigned', 'picking_up', 'delivering'];
  const onWay = (row: OrderShop) => ON_WAY.includes(row.orders?.status ?? '');
  const buckets = {
    new: active.filter((row) => row.status === 'pending'),
    prep: active.filter((row) => row.status === 'accepted' || row.status === 'preparing'),
    ready: active.filter((row) => row.status === 'ready' && !!row.orders?.courier_id && !onWay(row)),
    waiting: active.filter((row) => row.status === 'ready' && !row.orders?.courier_id),
    onway: active.filter(onWay),
  };
  const shown = buckets[stateTab];

  return (
    <Screen footer={<RoleTabs role="shop" active="orders" perms={perms} />}>
      <View style={[dirRow, { alignItems: 'center', justifyContent: 'space-between', gap: 12 }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <H1 style={text}>{t('orderBoard')}</H1>
          {shop ? <P muted style={text}>{shop.name}</P> : null}
        </View>
        <Btn label={t('refresh')} kind="secondary" small onPress={load} />
      </View>

      <NudgeCard role="shop" />

      {day ? (
        <View style={[dirRow, { justifyContent: 'space-between', backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12 }]}>
          <P muted style={text}>{`اتسلّم النهاردة · ${day.orders_count ?? 0}`}</P>
          {/* الرقم ده مش مكسب النهاردة: هو اللي اتسلّم واتحصّل ناقص اللي لازم
              يترجّع. «الصافي» كانت بتوعد بأكتر من كده. */}
          <P style={[text, { fontWeight: '800' }]}>{`${t('shopDayNet')} ${egp(day.net_cents ?? 0)}`}</P>
        </View>
      ) : null}

      {/* الشريط بيلفّ سطر تاني بدل ما يقص أي اسم على أضيق موبايل. */}
      <View style={[dirRow, { flexWrap: 'wrap', gap: 6, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: 12, padding: 6 }]}>
        {([
          ['new', TAB_LABEL.new, buckets.new.length],
          ['prep', TAB_LABEL.prep, buckets.prep.length],
          ['ready', TAB_LABEL.ready, buckets.ready.length],
          ['waiting', TAB_LABEL.waiting, buckets.waiting.length],
          ['onway', TAB_LABEL.onway, buckets.onway.length],
        ] as const).map(([key, label, n]) => (
          <Btn
            key={key}
            label={`${label} ${n}`}
            small
            kind={stateTab === key ? 'primary' : 'ghost'}
            onPress={() => setStateTab(key)}
          />
        ))}
      </View>

      {stateTab === 'waiting' ? (
        <HelpLink slug="shop-no-courier" text="مفيش مندوب بياخد الأوردر؟" />
      ) : (
        <HelpLink slug="shop-order-cancelled" text="أوردر اختفى من اللوحة؟" />
      )}
      {!shop ? <Note>{t('openShopPageFirst')}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}

      {!canSeeOrders && !loading ? (
        <Note tone="warn">الصلاحيات بتاعتك مش فيها الطلبات، فمش بتشوف قايمة الأوردرات. صاحب المحل هو اللي يفتحها لك من «الناس اللي بتشتغل في المحل».</Note>
      ) : null}

      {shown.length === 0 && canSeeOrders ? (
        // «مفيش طلبات شغالة» على تاب فاضي كذبة لو فيه أوردرات في تاب تاني:
        // صاحب المحل بيفتكر الأوردر اختفى. بنقول الحقيقة ونوديه على التاب اللي
        // فيه شغل بضغطة.
        (() => {
          const others = (Object.keys(buckets) as (keyof typeof buckets)[])
            .filter((key) => key !== stateTab && buckets[key].length > 0)
            .map((key) => ({ key, n: buckets[key].length, label: TAB_LABEL[key] }));
          if (others.length === 0) return <P muted style={text}>{t('noLiveOrders')}</P>;
          return (
            <View style={{ gap: 6 }}>
              <P muted style={text}>
                {`مفيش طلبات في «${TAB_LABEL[stateTab]}»، بس عندك ${others
                  .map((o) => `${o.n} في «${o.label}»`)
                  .join(' و ')}.`}
              </P>
              <View style={{ flexDirection: 'row-reverse', gap: 8, flexWrap: 'wrap' }}>
                {others.map((o) => (
                  <Btn key={o.key} label={o.label} kind="secondary" small onPress={() => setStateTab(o.key)} />
                ))}
              </View>
            </View>
          );
        })()
      ) : null}

      {shown.map((row) => {
        // عمر الأوردر باين على السطر: اللي مستني من ساعة مش زي اللي لسه واصل.
        const placedAt = row.orders?.placed_at ?? null;
        const waitedMs = placedAt ? nowMs - new Date(placedAt).getTime() : 0;
        const stale = row.status === 'pending' && waitedMs > 30 * 60 * 1000;
        // نفس مهلة السيرفر: ١٥ دقيقة من غير رد = إلغاء تلقائي (0273).
        const SHOP_REPLY_MS = 15 * 60 * 1000;
        const leftMs = placedAt ? SHOP_REPLY_MS - waitedMs : 0;
        const leftMinutes = Math.ceil(leftMs / 60000);
        return (
        <Fragment key={row.id}>
      <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <H2>{orderCode(row.orders?.code)}</H2>
            <Badge
              label={
                row.status === 'pending'
                  ? t('shopBoardPending')
                  : row.status === 'accepted'
                    ? t('shopBoardAccepted')
                    : // المندوب خد الأوردر: البلوك بيقول «اتاخد» مش «جاهز للاستلام».
                      row.picked_up_at
                      ? t('pickedUp')
                      : shopStatus(row.status)
              }
              tone={row.status === 'pending' ? 'warn' : 'ok'}
            />
          </View>
          <P muted>
            {/* المحل مش محتاج يعرف إن الأوردر «اتأكد من المحلات»: هو عايز يعرف
                الأوردر ده شايل كام محل وإمتى اتعمل. الحالة الداخلية كانت بتطبع
                هنا كأنها جملة مفيدة، وهي مش مفيدة لصاحب المحل. */}
            {dayTime(row.orders?.placed_at)} · {row.orders?.code ? orderCode(row.orders.code) : ''}
            {row.status === 'pending' && placedAt
              ? leftMs > 0
                ? ` · العميل مستني — فاضل ${Math.max(1, leftMinutes)} دقيقة والأوردر هيتلغي`
                : ' · الوقت خلص — الأوردر بيتلغي'
              : ''}
          </P>
          <Divider />
          {(row.order_items ?? []).map((item) => (
            <Row key={item.id} label={`${item.quantity} × ${item.name}`} value={egp(item.line_total_cents)} />
          ))}
          <Divider />
          <Row label={t('yourSubtotal')} value={egp(row.subtotal_cents)} strong />
          <Row label={t('payment')} value={row.payment_method === 'cash' ? t('cashOnDelivery') : t('walletTransfer')} />
          {row.payment_method === 'wallet' ? (
            <View style={{ gap: 10 }}>
              <ProofThread messages={threads[row.order_id] ?? []} />
              {ACTIVE.includes(row.status) && orderLive(row) ? (
                <View style={{ gap: 8 }}>
                  <Field label={t('proofShopReplyLabel')} value={reply} onChangeText={setReply} />
                  <Btn
                    label={t('proofShopReplyBtn')}
                    kind="ghost"
                    busy={busyId === `reply-${row.id}`}
                    disabled={reply.trim().length === 0}
                    onPress={async () => {
                      setBusyId(`reply-${row.id}`);
                      setError(null);
                      try {
                        await orderProofAdd(row.id, reply.trim(), null);
                        setReply('');
                        await load();
                      } catch (caught) {
                        setError(reported('shop order proof reply', caught));
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  />
                </View>
              ) : null}
            </View>
          ) : null}
          {row.payment_status === 'refunded' ? (
            row.refund_returned_at ? (
              <Note tone="ok">{t('refundReturned')}</Note>
            ) : (
              <Note tone="danger">{t('refundOwed', { amount: egp(row.subtotal_cents) })}</Note>
            )
          ) : null}
          {row.payment_method === 'wallet' && row.payment_status !== 'refunded' ? (
            // الحجز المسبق: العميل بيدوس «أنا حوّلت» في صفحة الأوردر، والتحويل
            // بيتكتب في orders.transfer_state مش في order_shops.payment_status.
            // من غير الفرع ده المطبخ ما كانش شايف تحويل مستني هنا، والأوردر
            // كان بيتلغي بعد ساعة وهو مش عارف إن فيه حاجة مستنية منه.
            row.orders?.transfer_state === 'claimed' && orderLive(row) ? (
              <View style={{ gap: 8 }}>
                <Note>العميل بيقول إنه حوّل. راجع التحويل على رقمك، وبعدها أكد إنه وصل.</Note>
                <Btn
                  label="أكدت استلام التحويل"
                  kind="ok"
                  busy={busyId === `book-${row.id}`}
                  onPress={async () => {
                    setBusyId(`book-${row.id}`);
                    setError(null);
                    try {
                      await confirmBookingTransfer(row.order_id);
                      // الشاشة كانت بتفضل تقول «العميل بيقول إنه حوّل» بعد
                      // الدوس لحد ما الصفحة تتحدث لوحدها، فالمطبخ يدوس تاني
                      // ويتخض. بنقلب الحالة في اللي معروض فورًا، وبعدها
                      // بنقرا من السيرفر زي العادة.
                      setRows((prev) =>
                        prev.map((r) =>
                          r.order_id === row.order_id && r.orders
                            ? { ...r, orders: { ...r.orders, transfer_state: 'confirmed' as const } }
                            : r,
                        ),
                      );
                      await load();
                    } catch (caught) {
                      reportHandled('shop booking transfer confirm', caught);
                      setError(readableDbError((caught as Error).message));
                    } finally {
                      setBusyId(null);
                    }
                  }}
                />
              </View>
            ) : row.payment_status === 'transfer_confirmed' || row.orders?.transfer_state === 'confirmed' ? (
              <Note tone="ok">{t('transferConfirmed')}</Note>
            ) : row.payment_status === 'transfer_claimed' && orderLive(row) ? (
              <View style={{ gap: 8 }}>
                {payments[row.id]?.transfer_reference ? (
                  <Row
                    label={t('transferRefLabel')}
                    value={payments[row.id].transfer_reference ?? ''}
                    ltr
                  />
                ) : null}
                <Btn
                  label={t('transferShopConfirm')}
                  kind="ok"
                  busy={busyId === `pay-${row.id}`}
                  onPress={() => confirmMoney(row)}
                />
              </View>
            ) : (
              <Note>{t('transferShopWaiting')}</Note>
            )
          ) : null}
          <Row label={t('deliverTo')} value={row.orders?.delivery_address_text ?? '—'} />
          <PhoneLink phone={contacts[row.order_id]?.phone ?? null} label={t('customerWord')} />
          {row.orders?.delivery_notes ? <Row label={t('customerNote')} value={row.orders.delivery_notes} /> : null}
          {row.reject_reason ? <Row label={t('rejectionReason')} value={row.reject_reason} /> : null}

          <Divider />
          {row.orders?.customer_id && meId && row.orders.customer_id === meId ? (
            <Note tone="warn">ده أوردرك إنت كعميل. مفيش أزرار للمحل على أوردر إنت طالبه.</Note>
          ) : row.status === 'pending' ? (
            rejecting === row.id ? (
              <View style={{ gap: 10 }}>
                <Field
                  label={t('whyReject')}
                  value={reason}
                  onChangeText={setReason}
                  placeholder={t('outOfStock')}
                />
                {/* العميل بيقرا اللي مكتوب هنا. مفيش أرقام ولا لينكات تعدي. */}
                <P muted style={text}>العميل هيقرا السبب ده. اكتبه قصير ومحترم، وسيب أرقامك وملاحظاتك لنفسك.</P>
                {/* زرار مقفول من غير سبب بيبان كأن التطبيق باظ: الدوسة بتتجاهل
                    في سكوت. بنسيب الدوسة تعدي وبنقول للشخص إن السبب مطلوب. */}
                <Btn
                  label={t('confirmRejection')}
                  kind="danger"
                  busy={busyId === row.id}
                  onPress={() => {
                    if (reason.trim().length === 0) {
                      setError('اكتب سبب الرفض الأول. العميل بيشوف السبب ده.');
                      return;
                    }
                    setError(null);
                    move(row, 'rejected', reason.trim());
                  }}
                />
                <Btn label={t('keepIt')} kind="ghost" onPress={() => setRejecting(null)} />
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {stale ? (
                  <Note tone="warn">
                    الأوردر ده مستني من فترة. مش هتقدر تجهزه؟ ارفضه بسبب، والعميل يشوف السبب ويطلب من مكان تاني.
                  </Note>
                ) : null}
                {failed[row.id] ? (
                  <View style={{ gap: 8 }}>
                    <Note tone="danger">{failed[row.id].message}</Note>
                    <Btn
                      label="جرّب تاني"
                      busy={busyId === row.id}
                      onPress={() => move(row, failed[row.id].target, failed[row.id].note)}
                    />
                  </View>
                ) : null}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Btn label={t('accept')} busy={busyId === row.id} onPress={() => move(row, 'accepted')} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Btn
                      label={stale ? 'ارفُضه بسبب' : t('reject')}
                      kind="danger"
                      onPress={() => setRejecting(row.id)}
                    />
                  </View>
                </View>
              </View>
            )
          ) : null}

          {row.status === 'accepted' ? (
            <Btn label={goods ? 'ابدأ التجهيز' : t('startPreparing')} busy={busyId === row.id} onPress={() => move(row, 'preparing')} />
          ) : null}

          {row.status === 'preparing' ? (
            <Btn label={t('markReady')} kind="ok" busy={busyId === row.id} onPress={() => move(row, 'ready')} />
          ) : null}

          {row.status === 'ready' ? (
            <Note tone="ok">{t('readyWaits')}</Note>
          ) : null}

          {/* المندوب بلّغ إنه مش قادر يوصل والأكل معاه: المحل هو اللي بيقول
              رفض يستلمه ولا لأ — إقرار، مش دوسة عابرة، وعليه بيتقرر الدين. */}
          {row.orders?.needs_help && !row.orders?.return_refused_at ? (
            <View style={{ gap: 6 }}>
              <Note tone="warn">
                المندوب مش قادر يوصل، والطلب معاه. لو رجّعلك الطلب ورفضت تستلمه، قول ده هنا —
                الإدارة مش هتقدر تسجل دين على العميل من غيره.
              </Note>
              {refuseFor === row.order_id ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Btn
                    label="أيوه، رفضت أستلم الطلب"
                    kind="danger"
                    small
                    busy={busyId === row.id}
                    onPress={async () => {
                      setBusyId(row.id);
                      setError(null);
                      try {
                        await withDeadline(shopRefuseReturn(row.order_id), 12000);
                        setRefuseFor(null);
                        await load();
                      } catch (caught) {
                        setError(readableDbError((caught as Error).message));
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  />
                  <Btn label="رجوع" kind="secondary" small onPress={() => setRefuseFor(null)} />
                </View>
              ) : (
                <Btn label="رفضت أستلم الطلب" kind="secondary" small onPress={() => setRefuseFor(row.order_id)} />
              )}
            </View>
          ) : null}

          {row.orders?.return_refused_at ? (
            <Note tone="ok">اتسجل إنك رفضت تستلم الطلب — الإدارة شايفاها.</Note>
          ) : null}
        </Card>
        {bills[row.order_id] ? <BillCard bill={bills[row.order_id] as Bill} /> : null}
        </Fragment>
        );
      })}

      {done.length > 0 ? (
        <>
          <H2 style={text}>{t('finished')}</H2>
          {done.map((row) => (
            <Card key={row.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <H2>{orderCode(row.orders?.code)}</H2>
                <Badge
                  label={
                    orderLive(row)
                      ? row.picked_up_at
                        ? t('pickedUp')
                        : shopStatus(row.status)
                      : status(row.orders?.status ?? '')
                  }
                  tone={orderLive(row) ? (row.status === 'rejected' ? 'danger' : 'chip') : 'danger'}
                />
              </View>
              <P muted>
                {dayTime(row.orders?.placed_at)} · {egp(row.subtotal_cents)}
              </P>
              {row.reject_reason ? <P muted style={text}>{t('reasonPrefix', { text: row.reject_reason })}</P> : null}
              {/* الأوردر اللي الساعة قفلته: المحل لازم يعرف إنه خسره لأنه مردش،
                  مش يشوف «اتلغى» وخلاص. النص بيمر على نفس فلتر الأسباب الآمنة. */}
              {!orderLive(row) && row.orders?.status !== 'delivered' ? (() => {
                const why = cancelReasonArabic(row.orders?.cancel_reason, 'محدش من المندوبين خد الأوردر في الوقت.');
                return why ? <P muted style={text}>{why}</P> : null;
              })() : null}
              {row.orders?.status === 'delivered' && row.orders.customer_id && shop ? (
                <>
                  <Divider />
                  <RatingCard
                    title={t('rateCustomerTitle')}
                    body={t('rateCustomerBodyShop')}
                    thanks={(stars) => t('rateCustomerThanks', { stars: String(stars) })}
                    current={customerRatings[row.order_id] ?? null}
                    onSubmit={async (stars, note) => {
                      await rateCustomer(row.order_id, row.orders!.customer_id, 'shop', shop.id, stars, note);
                      setCustomerRatings((prev) => ({ ...prev, [row.order_id]: stars }));
                    }}
                  />
                </>
              ) : null}
            </Card>
          ))}
        </>
      ) : null}

      {/* الزرار ده للعميل اللي بيشتغل في محل بس: صاحب المحل العادي ملوش محل تاني يرجع له. */}
      {profile?.also_customer === true ? (
        <Btn label={t('backToMyShop')} kind="ghost" onPress={() => router.replace('/shop')} />
      ) : null}
    </Screen>
  );
}
