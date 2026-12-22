import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { Btn, Card, H1, H2, Loading, Note, P, Row, Screen } from '../../src/components/ui';
import { RoleTabs } from '../../src/components/RoleTabs';
import { WalletCard } from '../../src/components/WalletCard';
import { CourierFeesCard } from '../../src/components/CourierFeesCard';
import { useI18n } from '../../src/lib/i18n';
import { egp, orderCode } from '../../src/lib/format';
import { courierDay, courierWallet, myCaptainCuts, myTrips, recentClosedOrder, type CaptainCut, type CourierDay, type CourierTrip, type CourierWallet } from '../../src/lib/courier';
import { cancelReasonArabic } from '../../src/lib/orders';
import { color, space } from '../../src/design/tokens';

/** أرباحي: كل اللي كسبته النهاردة، والكاش اللي في إيدك. */
export default function CourierEarnings() {
  const { text, t } = useI18n();
  const [day, setDay] = useState<CourierDay | null>(null);
  const [wallet, setWallet] = useState<CourierWallet | null>(null);
  // تاريخ المشاوير: قراية بس، وسقفه ٥٠ (قرار main ١٨ ديسمبر).
  const [trips, setTrips] = useState<CourierTrip[]>([]);
  // نصيب الكابتن: سطر منفصل، ومش بيتخصم من أجر المشوار المسجل.
  const [cuts, setCuts] = useState<CaptainCut[]>([]);
  const [loading, setLoading] = useState(true);
  // الطلب اللي كان في إيده واتلغى: مكانه في يومه، مش يختفي من السجل.
  const [lost, setLost] = useState<{ code: string; status: string; earningCents: number } | null>(null);
  // الفلوس ما تتعرضش كأنها «النهاردة» وهي مش كده. لو القراءة فشلت بنقول إن ده
  // آخر اللي عرفناه، وبنحاول لوحدنا كل عشر ثواني.
  const [stale, setStale] = useState(false);
  const [lastOkAt, setLastOkAt] = useState<number | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const load = useCallback(async () => {
    let ok = true;
    try {
      setDay(await courierDay());
    } catch {
      ok = false;
    }
    try {
      setWallet(await courierWallet());
      setTrips(await myTrips(50));
      setCuts(await myCaptainCuts());
    } catch {
      ok = false;
    }
    const closed = await recentClosedOrder().catch(() => null);
    setLost(closed ? { code: closed.code, status: closed.status, earningCents: Number(closed.earning_cents ?? 0) } : null);
    if (ok) {
      setLastOkAt(Date.now());
      setStale(false);
    } else {
      setStale(true);
    }
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    if (!stale) return;
    const timer = setTimeout(() => {
      setRetryTick((n) => n + 1);
      load();
    }, 10000);
    return () => clearTimeout(timer);
  }, [stale, load, retryTick]);

  if (loading) return <Loading />;

  return (
    <Screen footer={<RoleTabs role="courier" active="earnings" />}>
      <H1 style={text}>أرباحي</H1>
      {stale ? (
        <Card>
          <P style={text}>
            {lastOkAt
              ? `مش قادرين نحدّث أرباحك. الأرقام اللي تحت آخر حاجة عرفناها، من ${Math.max(1, Math.round((Date.now() - lastOkAt) / 60000))} دقيقة، وبنحاول تاني.`
              : 'مش قادرين نقرا أرباحك دلوقتي، فالأرقام اللي تحت مش مضمونة. بنحاول تاني.'}
          </P>
          <Btn label="حدّث" kind="secondary" small onPress={() => load()} />
        </Card>
      ) : null}
      {/* المحفظة: قراية بس ومقفولة لحد ١ مارس (wallet_is_open). */}
      <WalletCard />
      {/* مصاريف الخدمة: بتظهر بس بعد 1 مارس، والأرقام من السيرفر. */}
      <CourierFeesCard />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Card style={{ flex: 1 }}>
          <P muted style={text}>أرباح النهاردة</P>
          <P style={[text, { fontSize: 18, fontWeight: '800', color: color.success }]}>{egp(day?.earning_cents ?? 0)}</P>
          <P muted style={text}>{`${day?.trips_count ?? 0} طلب`}</P>
        </Card>
        <Card style={{ flex: 1 }}>
          {/* الرقم ده فلوس المحلات اللي المندوب دفعها ولسه ما رجعهاش للمنصة،
              مش الكاش اللي في جيبه ومش أرباحه. الاسم القديم كان بيوعد بغير كده. */}
          <P muted style={text}>كاش المحلات</P>
          <P style={[text, { fontSize: 18, fontWeight: '800', color: color.warn }]}>{egp(Math.abs(wallet?.cash_in_hand_cents ?? 0))}</P>
          <P muted style={text}>
            {(wallet?.cash_in_hand_cents ?? 0) > 0
              ? t('cashPlatformOwesLong')
              : (wallet?.cash_in_hand_cents ?? 0) < 0
                ? t('cashOwedToPlatformLong')
                : t('cashClearLong')}
          </P>
        </Card>
      </View>

      {/* قرار عبدالله (٢١ ديسمبر ٨:٤١): المندوب يشوف أجره ونصيب القائد
          والصافي اللي في إيده، كل بند في سطر — مش رقم واحد مدغوط. */}
      {(() => {
        const today = new Date();
        const cutsToday = cuts.filter((c) => sameLocalDay(new Date(c.at), today));
        const cutTotal = cutsToday.reduce((sum, c) => sum + Math.abs(c.amount_cents), 0);
        const gross = day?.earning_cents ?? 0;
        return (
          <Card>
            <Row label="أجر النهاردة" value={egp(gross)} />
            <Row label="نصيب القائد" value={cutTotal > 0 ? `- ${egp(cutTotal)}` : egp(0)} />
            <Row label="الصافي" value={egp(Math.max(0, gross - cutTotal))} />
          </Card>
        );
      })()}

      {lost ? (
        lost.earningCents > 0 ? (
          // الطلب اتلغى بعد ما المندوب خده: المنصة بتدفعله أجرة المشوار،
          // فالكارت مايقولش «مش داخل في أرباح النهاردة» وهو مستحق فيها.
          <Note tone="warn">{`طلب ${orderCode(lost.code)} اتلغى وهو معاك، وأجرة المشوار (${egp(lost.earningCents)}) هتتسجل لك في أرباحك.`}</Note>
        ) : (
          <Note tone="warn">{`طلب ${orderCode(lost.code)} اتلغى وهو معاك، فمش داخل في أرباح النهاردة.`}</Note>
        )
      ) : null}
      {day && day.unrecorded_count > 0 ? (
        <Note tone="warn">{`${day.unrecorded_count} طلب من غير أجرة مسجلة`}</Note>
      ) : null}

      {day && (day.cancelled_trips?.length ?? 0) > 0 ? (
        <Card>
          {/* المشوار اللي اتلغى وهو ماسكه بيفضل في سجله اليوم: لو حصل خلاف
              على إنه كان على الطلب ده، تطبيقه هو اللي يثبته. الأجرة بتظهر
              مسجلة أو لأ، ومش بتتحسب في إجمالي الأرباح. */}
          <H2 style={text}>اتلغى وهو معاك</H2>
          {day.cancelled_trips!.map((trip) => (
            <Row
              key={trip.order_id}
              label={`${orderCode(trip.code)}${trip.picked_stops > 0 ? ' · كنت في الطريق' : ' · قبل ما تستلم'}${trip.fee_recorded ? ` · أجرة المشوار ${egp(trip.fee_cents)}` : ' · من غير أجرة'}`}
              value={cancelReasonArabic(trip.cancel_reason, 'محدش من المندوبين خد الطلب في الوقت.') ?? 'اتلغى'}
            />
          ))}
          <P muted style={text}>المشاوير دي مش داخلة في أرباح النهاردة.</P>
        </Card>
      ) : null}

      {cuts.length > 0 ? (
        <Card>
          {/* نصيب الأسطول: سطر مستقل عشان المندوب يشوفه وميتلخبطش مع أجره. */}
          <H2 style={text}>نصيب الأسطول</H2>
          {cuts.map((cut) => (
            <Row
              key={cut.id}
              label={`${orderCode(cut.code)} · ${cut.fleet_name ?? 'أسطول'}`}
              value={egp(cut.amount_cents)}
            />
          ))}
          <P muted style={text}>
            ده نصيب الأسطول اللي إنت تابع له، بيتسجل سطر لوحده ومش بيتخصم من أجر المشوار.
          </P>
        </Card>
      ) : null}

      <Card>
        <H2 style={text}>مشاوير فاتت</H2>
        {trips.length === 0 ? (
          <P muted style={text}>لسه مفيش مشاوير مقفولة.</P>
        ) : (
          <>
            {trips.map((trip) => (
              <Row
                key={trip.id}
                label={`${orderCode(trip.code)} · ${new Date(trip.closed_at).toLocaleDateString('ar-EG')}${trip.shops ? ` · ${trip.shops}` : ''}${
                  trip.status === 'delivered' ? '' : ` · ${trip.status === 'cancelled' ? 'اتلغى' : 'فشل'}`
                }`}
                value={egp(trip.earning_cents)}
              />
            ))}
            {trips.length >= 50 ? (
              <P muted style={text}>دي آخر ٥٠ مشوار. القايمة الأقدم هتيجي بعد الإطلاق.</P>
            ) : null}
          </>
        )}
      </Card>

      <Card>
        <H2 style={text}>طلبات النهاردة</H2>
        {!day || day.trips.length === 0 ? (
          <P muted style={text}>لسه مفيش طلبات النهاردة.</P>
        ) : (
          day.trips.map((trip) => (
            <Row
              key={trip.code}
              label={`${orderCode(trip.code)}${trip.fee_recorded ? '' : ' · الأجرة مش مسجلة'}`}
              value={egp(trip.fee_cents)}
            />
          ))
        )}
      </Card>
    </Screen>
  );
}

/** نفس اليوم بتوقيت الجهاز: الخصم بيتحسب في يوم المشوار اللي اتعمل فيه. */
function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}
