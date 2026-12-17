import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { Card, H1, H2, Loading, Note, P, Row, Screen } from '../../src/components/ui';
import { RoleTabs } from '../../src/components/RoleTabs';
import { useI18n } from '../../src/lib/i18n';
import { egp, egpInline } from '../../src/lib/format';
import { myShops, shopDay, type Shop, type ShopDay, type ShopDayOrder } from '../../src/lib/shops';
import { reportHandled } from '../../src/lib/errorReport';
import { readableDbError } from '../../src/lib/messages';
import { color, space } from '../../src/design/tokens';

/** الفلوس: كل اللي المحل عمله النهاردة، في تبويب لوحده بدل ما يبقى كارت في النص. */
export default function ShopMoney() {
  const { text } = useI18n();
  const [shop, setShop] = useState<Shop | null>(null);
  const [day, setDay] = useState<ShopDay | null>(null);
  const [loading, setLoading] = useState(true);
  // فشل التحميل ما ينفعش يبان كأنه صفر: صاحب المحل بيقرا الصفر ده على إنه فلوسه.
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        try {
          const shops = await myShops();
          const mine = shops[0] ?? null;
          setShop(mine);
          setError(null);
          if (mine) {
            try {
              setDay(await shopDay(mine.id));
            } catch (caught) {
              reportHandled('shop money day', caught);
              setDay(null);
              setError(readableDbError(String((caught as { message?: string })?.message ?? 'مش قادر أجيب أرقام النهاردة')));
            }
          }
        } catch (caught) {
          reportHandled('shop money shops', caught);
          setError(readableDbError(String((caught as { message?: string })?.message ?? 'مش قادر أجيب بيانات المحل')));
        } finally {
          setLoading(false);
        }
      })();
    }, []),
  );

  if (loading) return <Loading />;

  // الأوردر الملغي ماينفعش يعدّ في القايمة كأنه فلوس. واللي لسه ما اتقبلش فلوس
  // مش مكسب: بنقول الاتنين بالاسم بدل ما الرقم الكبير يبقى لغز.
  const isCancelled = (o: ShopDayOrder) =>
    o.order_status === 'cancelled' || o.order_status === 'failed' || o.stop_status === 'rejected' || o.stop_status === 'dropped';
  const isPending = (o: ShopDayOrder) => !isCancelled(o) && o.stop_status === 'pending';
  const pendingCents = (day?.orders ?? []).filter(isPending).reduce((sum, o) => sum + o.subtotal_cents, 0);
  const pendingCount = (day?.orders ?? []).filter(isPending).length;
  const countedCount = (day?.orders ?? []).filter((o) => !isCancelled(o)).length;
  // الأرقام بقت من السيرفر (0139): مفيش حساب في الشاشة، فماينفعش يختلفوا.
  const earnedCents = day?.earned_cents ?? 0;
  const earnedCount = day?.earned_count ?? 0;
  // المكسب اللي جاي من أوردر اتلغى بعد ما المندوب دفع للمحل: الفلوس وصلت
  // فعلاً، بس الأوردر مش أوردر وصله عميل. الإجمالي ما بيتغيرش، وبيتقسم
  // قدام صاحب المحل بدل ما الرقم الكبير يبقى لغز.
  const coveredCents = (day?.orders ?? [])
    .filter(
      (o) =>
        ['cancelled', 'failed'].includes(String(o.order_status ?? '')) &&
        ['cash_paid_to_shop', 'cash_collected'].includes(String(o.payment_status ?? '')),
    )
    .reduce((sum, o) => sum + o.subtotal_cents, 0);
  const deliveredCents = Math.max(0, earnedCents - coveredCents);
  const waitingCents = day?.pending_cents ?? pendingCents;
  const waitingCount = day?.pending_count ?? pendingCount;
  const cancelledCents = day?.cancelled_cents ?? 0;
  const cancelledCount = day?.cancelled_count ?? (day?.orders_count ?? 0) - countedCount;

  return (
    <Screen footer={<RoleTabs role="shop" active="money" />}>
      <H1 style={text}>فلوس النهاردة</H1>
      {shop ? <P muted style={text}>{shop.name}</P> : null}
      {error ? <Note tone="warn">{error}</Note> : null}
      {/* «مفيش حساب لسه» لما التحميل فشل بتبقى كذبة: بيقراها صاحب المحل على إنها
          فلوسه صفر. السطر ده بيظهر بس لما الطلب نجح فعلًا ومفيش أوردرات. */}
      {!day && !error ? <Note>مفيش حساب لسه. أول أوردر هيظهر هنا.</Note> : null}
      {day ? (
        <>
          {/* السؤال اللي في دماغ صاحب المحل: كسبت كام؟ الرقم الكبير يبقى المكسب
              اللي اتقفل، واللي فلوسه لسه ما اتقفلتش يقف جنبه ومكتوب عليه إنه مش مكسب. */}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Card style={{ flex: 1 }}>
              <P muted style={text}>كسبت النهاردة</P>
              {/* «كسبت» = اللي اتسلّم بس. الفلوس اللي وصلت من أوردر اتلغى
                  بتتقال في سطرها لوحدها تحت، مش جوّه الرقم الكبير — الرقم
                  الكبير كان بيقول ٢٠٠ وفيهم ٢٥ من أوردر ما وصلش. */}
              <P style={[text, { fontSize: 22, fontWeight: '800', color: color.success }]}>{egp(deliveredCents)}</P>
              <P muted style={text}>{`${earnedCount} أوردر اتقفل`}</P>
              {coveredCents > 0 ? (
                <P muted style={text}>
                  {`وفيه كمان ${egpInline(coveredCents)} وصلوا من أوردرات اتلغت بعد ما المندوب دفع للمحل — مش محسوبين في الرقم اللي فوق.`}
                </P>
              ) : null}
            </Card>
            <Card style={{ flex: 1 }}>
              <P muted style={text}>فلوس لسه ما اتقفلتش</P>
              <P style={[text, { fontSize: 22, fontWeight: '800', color: color.warn }]}>{egp(waitingCents)}</P>
              <P muted style={text}>{waitingCount > 0 ? `${waitingCount} أوردر، وممكن يتلغى` : 'مفيش حاجة معلقة'}</P>
            </Card>
          </View>
          <Card>
            <H2 style={text}>تفصيل النهاردة</H2>
            <Row label="أوردرات اتقفلت (مكسب)" value={egp(deliveredCents)} strong />
            {coveredCents > 0 ? (
              <Row label="منها أوردرات اتلغت بعد ما المندوب دفع للمحل" value={egp(coveredCents)} />
            ) : null}
            {coveredCents > 0 ? <Row label="من أوردرات وصلت للعميل" value={egp(deliveredCents)} /> : null}
            {waitingCount > 0 ? <Row label="أوردرات فلوسها لسه ما اتقفلتش (مش مكسب)" value={egp(waitingCents)} /> : null}
            {cancelledCount > 0 ? <Row label={`أوردرات ملغية (${cancelledCount})`} value={`${egp(cancelledCents)} · مش محسوبة`} /> : null}
            {day.refund_owed_count > 0 ? (
              <Row label="فلوس لسه ترجع للعميل" value={egp(day.refund_owed_cents)} />
            ) : null}
            <P muted style={text}>
              {`صافي النهاردة ${egp(day.net_cents)} بعد أي فلوس لسه ترجع للعميل.`}
            </P>
          </Card>
          <Card>
            <H2 style={text}>الأوردرات</H2>
            {day.orders.length === 0 ? (
              <P muted style={text}>لسه مفيش أوردرات النهاردة.</P>
            ) : (
              day.orders.map((order) =>
                isCancelled(order) ? (
                  // ملغي: بنشيل الرقم ونقول ليه، عشان مايتجمعش في دماغ صاحب المحل.
                  <Row key={order.code} label={`#${order.code} · ${order.stop_status === 'rejected' ? 'رفضته' : 'اتلغى'}`} value="مش محسوب" />
                ) : isPending(order) ? (
                  <Row key={order.code} label={`#${order.code} · فلوسه ما اتقفلتش`} value={egp(order.subtotal_cents)} />
                ) : (
                  <Row key={order.code} label={`#${order.code}`} value={egp(order.subtotal_cents)} />
                ),
              )
            )}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
