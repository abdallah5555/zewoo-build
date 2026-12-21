import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Badge, Btn, Card, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color, money } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { opsCouriers, opsLedger, opsOrders, type OpsCourierRow, type OpsLedgerRow, type OpsOrderRow } from '../../../src/lib/opsAdmin';

const PERIODS = [
  { key: 1, label: 'النهاردة' },
  { key: 7, label: '٧ أيام' },
  { key: 30, label: '٣٠ يوم' },
];

const DEAD = ['cancelled', 'failed'];

/** رقم قصير للبطاقات: البطاقة ضيقة، و"جنيه" لوحدها بتكسر السطر. */
function moneyShort(cents: number): string {
  return `${Math.round(cents / 100).toLocaleString('ar-EG')} ج.م`;
}

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

function dayLabel(key: string): string {
  const d = new Date(`${key}T00:00:00`);
  return d.toLocaleDateString('ar-EG', { weekday: 'short' });
}

export default function AdminReports() {
  const [orders, setOrders] = useState<OpsOrderRow[]>([]);
  const [ledger, setLedger] = useState<OpsLedgerRow[]>([]);
  const [couriers, setCouriers] = useState<OpsCourierRow[]>([]);
  const [days, setDays] = useState(7);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [o, l, c] = await Promise.all([opsOrders(), opsLedger(), opsCouriers()]);
      setOrders(o);
      setLedger(l);
      setCouriers(c);
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل الأرقام'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const since = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (days - 1));
    return d;
  }, [days]);

  const inWindow = useMemo(
    () => orders.filter((o) => new Date(o.created_at) >= since),
    [orders, since],
  );

  const delivered = inWindow.filter((o) => o.status === 'delivered');
  const dead = inWindow.filter((o) => DEAD.includes(o.status));
  const sales = delivered.reduce((sum, o) => sum + o.total_cents, 0);
  const delivery = delivered.reduce((sum, o) => sum + o.delivery_fee_cents, 0);
  const basket = delivered.reduce((sum, o) => sum + o.basket_total_cents, 0);
  const avg = delivered.length ? Math.round(sales / delivered.length) : 0;
  const cancelRate = inWindow.length ? Math.round((dead.length / inWindow.length) * 100) : 0;

  const perDay = useMemo(() => {
    const buckets = new Map<string, { orders: number; sales: number }>();
    for (let i = 0; i < days; i += 1) {
      const d = new Date(since);
      d.setDate(since.getDate() + i);
      buckets.set(dayKey(d.toISOString()), { orders: 0, sales: 0 });
    }
    for (const o of inWindow) {
      const key = dayKey(o.created_at);
      const row = buckets.get(key);
      if (!row) continue;
      row.orders += 1;
      if (o.status === 'delivered') row.sales += o.total_cents;
    }
    return Array.from(buckets.entries()).map(([key, v]) => ({ key, ...v }));
  }, [inWindow, since, days]);

  const peak = Math.max(1, ...perDay.map((d) => d.orders));

  const openLedger = ledger.filter((l) => l.status === 'open');
  const owedShops = openLedger
    .filter((l) => l.kind.includes('shop'))
    .reduce((sum, l) => sum + l.amount_cents, 0);
  const courierEarnings = couriers.reduce((sum, c) => sum + (c.earnings_open_cents ?? 0), 0);
  const courierCash = couriers.reduce((sum, c) => sum + (c.open_cash_cents ?? 0), 0);

  const topCouriers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of delivered) {
      const name = o.courier_name ?? 'بدون مندوب';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [delivered]);

  return (
    <AdminShell
      title="التقارير"
      subtitle={`${inWindow.length} أوردر في آخر ${days === 1 ? 'يوم' : `${days} يوم`}`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {PERIODS.map((p) => (
          <Btn
            key={p.key}
            label={p.label}
            kind={days === p.key ? 'primary' : 'secondary'}
            small
            onPress={() => setDays(p.key)}
          />
        ))}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="أوردرات" value={String(inWindow.length)} hint={`${delivered.length} وصل`} />
        <Kpi label="مبيعات" value={moneyShort(sales)} tone="earned" hint="اللي اتسلّم بس" />
        <Kpi label="متوسط الأوردر" value={moneyShort(avg)} hint="للسلات اللي وصلت" />
        <Kpi label="نسبة الإلغاء" value={`${cancelRate}%`} tone={cancelRate > 20 ? 'alert' : 'neutral'} hint={`${dead.length} ملغي`} />
      </View>

      <Card>
        <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>الأوردرات يوم بيوم</Text>
        {loading ? <Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>بتحممّل…</Text> : null}
        {perDay.map((d) => (
          <View key={d.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.faint, width: 58, textAlign: 'right' }}>
              {dayLabel(d.key)}
            </Text>
            <View style={{ flex: 1, height: 18, borderRadius: 9, backgroundColor: color.surfaceAlt, overflow: 'hidden' }}>
              <View
                style={{
                  width: `${Math.round((d.orders / peak) * 100)}%`,
                  height: '100%',
                  borderRadius: 9,
                  backgroundColor: d.orders ? color.primary : 'transparent',
                }}
              />
            </View>
            <Text style={{ fontSize: 12, fontWeight: '800', color: color.ink, width: 26, textAlign: 'left' }}>
              {d.orders}
            </Text>
            <Text style={{ fontSize: 11, fontWeight: '600', color: color.muted, width: 74, textAlign: 'left' }}>
              {egp(d.sales)}
            </Text>
          </View>
        ))}
      </Card>

      <Card>
        <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>فلوس الفترة</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>قيمة السلع</Text>
            <Text style={{ fontSize: 14, fontWeight: '800', color: money.neutral }}>{egp(basket)}</Text>
          </View>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>رسوم التوصيل</Text>
            <Text style={{ fontSize: 14, fontWeight: '800', color: money.neutral }}>{egp(delivery)}</Text>
          </View>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>مستحق للمحلات</Text>
            <Text style={{ fontSize: 14, fontWeight: '800', color: money.owed }}>{egp(owedShops)}</Text>
          </View>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>أرباح المندوبين</Text>
            <Text style={{ fontSize: 14, fontWeight: '800', color: money.owed }}>{egp(courierEarnings)}</Text>
          </View>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>كاش في إيد المندوبين</Text>
            <Text style={{ fontSize: 14, fontWeight: '800', color: money.owed }}>{egp(courierCash)}</Text>
          </View>
        </View>
        <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted, lineHeight: 19 }}>
          المستحق للمحلات وأرباح المندوبين أرقام لحظية من الدفتر، مش مقصورة على الفترة اللي فوق.
        </Text>
      </Card>

      <Card>
        <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>أكتر مندوبين سلّموا</Text>
        {topCouriers.length === 0 ? (
          <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted }}>مفيش توصيل في الفترة دي.</Text>
        ) : null}
        {topCouriers.map(([name, count]) => (
          <View key={name} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: color.ink, flexShrink: 1 }}>{name}</Text>
            <Badge label={`${count} أوردر`} tone="chip" />
          </View>
        ))}
      </Card>
    </AdminShell>
  );
}
