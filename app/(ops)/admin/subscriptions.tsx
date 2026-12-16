import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Field, Note, SectionTitle, Toggle } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color, money } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { readableDbError } from '../../../src/lib/messages';
import {
  opsSetShopSubscription,
  opsSetSubscriptionSettings,
  opsShopSubscriptions,
  type ShopSubscriptionRow,
  type ShopSubscriptions,
} from '../../../src/lib/subscriptions';

/** ٣٠ يوم من النهاردة، بالشكل اللي بنكتبه في الخانة */
function inDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function AdminSubscriptions() {
  const [data, setData] = useState<ShopSubscriptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [price, setPrice] = useState('');
  const [period, setPeriod] = useState('30');
  const [dates, setDates] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setError(null);
      const next = await opsShopSubscriptions();
      setData(next);
      setEnabled(next.enabled);
      setPrice(next.price_cents ? String(next.price_cents / 100) : '');
      setPeriod(String(next.period_days));
      const nextDates: Record<string, string> = {};
      for (const shop of next.shops) {
        nextDates[shop.shop_id] = shop.expires_at ?? inDays(next.period_days);
      }
      setDates(nextDates);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function saveSettings() {
    setBusy('settings');
    setError(null);
    setSaved(null);
    try {
      const priceCents = price.trim() ? Math.round(Number(price.replace(',', '.')) * 100) : 0;
      const days = Number(period.trim() || 30);
      if (!Number.isFinite(priceCents) || priceCents < 0) throw new Error('اكتب سعر صحيح، أو سيبه فاضي لصفر.');
      if (!Number.isFinite(days) || days < 1 || days > 366) throw new Error('المدة لازم تكون بين يوم و٣٦٦ يوم.');
      await opsSetSubscriptionSettings({ enabled, price_cents: priceCents, period_days: days });
      await load();
      setSaved('الإعدادات اتحفظت. مفيش أي مبلغ بيتحصل، دي أرقام بس.');
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  async function saveShop(shop: ShopSubscriptionRow, active: boolean) {
    setBusy(shop.shop_id);
    setError(null);
    setSaved(null);
    try {
      const value = dates[shop.shop_id] ?? inDays(data?.period_days ?? 30);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('التاريخ بالشكل ده: 2027-01-31');
      await opsSetShopSubscription({ shop_id: shop.shop_id, expires_at: value, is_active: active });
      await load();
      setSaved(`${shop.name} اتحدّث.`);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  const shops = data?.shops ?? [];
  const subscribed = shops.filter((shop) => shop.subscribed).length;
  const expiring = shops.filter((shop) => shop.subscribed && (shop.days_left ?? 999) <= 7).length;

  return (
    <AdminShell
      title="اشتراك المحلات"
      subtitle={data?.enabled ? `مفتوح · ${egp(data.price_cents)} / ${data.period_days} يوم` : 'مقفول وعلى صفر'}
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}
      {saved ? <Note tone="ok">{saved}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="سعر الاشتراك" value={egp(data?.price_cents ?? 0)} hint={`كل ${data?.period_days ?? 30} يوم`} tone="owed" />
        <Kpi label="محلات مشتركة" value={String(subscribed)} hint={`من ${shops.length} محل`} />
        <Kpi label="قرب ينتهي" value={String(expiring)} hint="آخر ٧ أيام" tone={expiring ? 'alert' : 'neutral'} />
      </View>

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
          الاشتراك هنا بيتسجل ويبان بس. مفيش أي مبلغ بيتحصل من أي محل، والمحل اللي مش مشترك
          بيفضل شغال عادي وبيستقبل أوردرات. السويتش ده بيفتح الفكرة، مش بيقفل حد.
        </Text>
      </Card>

      <SectionTitle>إعدادات الاشتراك</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: color.ink }}>{enabled ? 'مفتوح' : 'مقفول'}</Text>
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted }}>لو مقفول، السعر مش بيتطبق على أي محل.</Text>
          </View>
          <Toggle value={enabled} onChange={setEnabled} />
        </View>
        <Field label="السعر الشهري (جنيه)" value={price} onChangeText={setPrice} keyboardType="numeric" placeholder="0" />
        <Field label="المدة (أيام)" value={period} onChangeText={setPeriod} keyboardType="numeric" placeholder="30" />
        <Btn label="احفظ الإعدادات" busy={busy === 'settings'} onPress={saveSettings} />
      </Card>

      <SectionTitle>المحلات</SectionTitle>
      {!loading && shops.length === 0 ? <Note>مفيش محلات لسه.</Note> : null}
      {shops.map((shop) => (
        <Card key={shop.shop_id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }} numberOfLines={1}>{shop.name}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted }}>
                {shop.subscribed
                  ? `مشترك لحد ${new Date(shop.expires_at as string).toLocaleDateString('ar-EG', { dateStyle: 'short' })}${shop.days_left !== null ? ` · فاضل ${shop.days_left} يوم` : ''}`
                  : shop.expires_at
                    ? 'الاشتراك انتهى'
                    : 'مش مشترك'}
              </Text>
            </View>
            {/* الشارة للحالات اللي محتاجة انتباه بس؛ «مش مشترك» مكتوبة تحت خلاص */}
            {shop.subscribed || shop.is_active ? (
              <Badge label={shop.subscribed ? 'مشترك' : 'متوقف'} tone={shop.subscribed ? 'ok' : 'warn'} />
            ) : null}
          </View>
          <Field
            label="مشترك لحد"
            value={dates[shop.shop_id] ?? ''}
            onChangeText={(value) => setDates({ ...dates, [shop.shop_id]: value })}
            placeholder="2027-01-31"
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Btn label="فعّل الاشتراك" small busy={busy === shop.shop_id} onPress={() => saveShop(shop, true)} />
            <Btn label="وقّفه" kind="secondary" small busy={busy === shop.shop_id} onPress={() => saveShop(shop, false)} />
          </View>
        </Card>
      ))}
    </AdminShell>
  );
}
