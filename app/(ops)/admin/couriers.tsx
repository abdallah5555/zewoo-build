import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Cell, DataTable, RowLink } from '../../../src/components/admin/Table';
import { Badge, Btn, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color, money } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { sinceLabel } from '../../../src/lib/location';
import { CourierPins, type CourierPin } from '../../../src/components/CourierPins';
import { supabase } from '../../../src/lib/supabase';
import { opsReimburseCancelled, opsStopCourier } from '../../../src/lib/opsAdmin';
import { opsCouriers, type OpsCourierRow } from '../../../src/lib/opsAdmin';

export default function AdminCouriers() {
  const [rows, setRows] = useState<OpsCourierRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pins, setPins] = useState<CourierPin[]>([]);

  const load = useCallback(async () => {
    try {
      setError(null);
      const couriers = await opsCouriers();
      setRows(couriers);
      // آخر موقع لكل مندوب: الأوبس مسموح له يقرا الجدول كله.
      const { data: places } = await supabase.from('courier_locations').select('courier_id, lat, lng, seen_at');
      const byId = new Map(couriers.map((row) => [row.profile_id, row.full_name ?? row.phone ?? 'مندوب']));
      setPins(
        ((places ?? []) as { courier_id: string; lat: number; lng: number; seen_at: string | null }[])
          .filter((place) => place.lat != null && place.lng != null)
          .map((place) => ({
            id: place.courier_id,
            name: byId.get(place.courier_id) ?? 'مندوب',
            lat: place.lat,
            lng: place.lng,
            seen_at: place.seen_at,
          })),
      );
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل المناديب'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    try { await fn(); await load(); }
    catch (e: any) { setError(readableDbError(e?.message ?? 'مش نفع')); }
    finally { setBusy(null); }
  }

  const online = rows.filter((r) => r.is_available).length;
  const cash = rows.reduce((sum, r) => sum + (r.open_cash_cents ?? 0), 0);
  const owed = rows.reduce((sum, r) => sum + (r.earnings_open_cents ?? 0), 0);

  return (
    <AdminShell title="المناديب" subtitle={`${rows.length} مندوب · ${online} متاح دلوقتي`} actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}>
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="مناديب على المنصة" value={String(rows.length)} hint="كل الحسابات" />
        <Kpi label="متاح دلوقتي" value={String(online)} tone="earned" hint="بيستقبل سلات" />
        <Kpi label="كاش في إيدهم" value={egp(cash)} tone="owed" hint="مستحق للمحلات" />
        <Kpi label="أرباح مستحقة" value={egp(owed)} tone="owed" hint="لسه ما اتصرفتش" />
      </View>

      {pins.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>المناديب على الخريطة</Text>
          <CourierPins pins={pins} />
        </View>
      ) : null}

      <DataTable<OpsCourierRow>
        rows={rows}
        keyOf={(row) => row.profile_id}
        empty={loading ? 'بتحممّل…' : 'مفيش مناديب لسه.'}
        footer={<Text style={{ fontSize: 11.5, fontWeight: '700', color: color.muted }}>{rows.length} مندوب</Text>}
        columns={[
          {
            key: 'name',
            label: 'المندوب',
            width: 230,
            render: (row) => (
              <View style={{ gap: 1 }}>
                <Cell strong wrap>{row.full_name ?? '—'}</Cell>
                <Text style={{ fontSize: 11, fontWeight: '600', color: color.faint, writingDirection: 'ltr', textAlign: 'right' }}>{row.phone ?? '—'}</Text>
              </View>
            ),
          },
          { key: 'state', label: 'الحالة', width: 120, render: (row) => <Badge label={row.is_suspended ? 'موقوف' : row.is_available ? 'متاح' : 'مش متاح'} tone={row.is_suspended ? 'danger' : row.is_available ? 'ok' : 'chip'} /> },
          { key: 'stops', label: 'سلات شغالة', width: 110, align: 'end', render: (row) => <Cell ltr>{String(row.active_orders ?? 0)}</Cell> },
          {
            key: 'cash',
            label: 'كاش معاه',
            width: 130,
            align: 'end',
            render: (row) => (
              <View style={{ gap: 1 }}>
                <Cell strong>{egp(row.open_cash_cents)}</Cell>
                {row.cancelled_debt_cents > 0 ? (
                  <Text style={{ fontSize: 11, fontWeight: '700', color: money.owed }}>
                    {`+ ${egp(row.cancelled_debt_cents)} على أوردر ملغي`}
                  </Text>
                ) : null}
              </View>
            ),
          },
          { key: 'earn', label: 'أرباح مستحقة', width: 130, align: 'end', render: (row) => <Text style={{ fontSize: 13, fontWeight: '700', color: money.owed }}>{egp(row.earnings_open_cents)}</Text> },
          {
            key: 'seen',
            label: 'آخر تحديث موقع',
            width: 140,
            render: (row) => (
              <Text style={{ fontSize: 12, fontWeight: '700', color: row.is_available ? color.ink : color.faint }}>
                {row.last_seen_at ? sinceLabel(row.last_seen_at) : 'مش معروف'}
              </Text>
            ),
          },
          { key: 'rating', label: 'التقييم', width: 100, align: 'end', render: (row) => <Cell ltr>{row.rating_count ? `${row.rating_avg.toFixed(1)} (${row.rating_count})` : '—'}</Cell> },
          {
            key: 'act',
            label: '',
            width: 200,
            align: 'end',
            render: (row) => (
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <Btn
                  label={row.is_suspended ? 'شغّله' : 'وقفه'}
                  kind={row.is_suspended ? 'primary' : 'secondary'}
                  small
                  busy={busy === row.profile_id}
                  onPress={() => act(row.profile_id, () => opsStopCourier(row.profile_id, !row.is_suspended, row.is_suspended ? null : 'إيقاف من لوحة الإدارة'))}
                />
                <RowLink label="التفاصيل" onPress={() => router.push(`/admin/couriers/${row.profile_id}` as never)} />
              </View>
            ),
          },
        ]}
      />
    </AdminShell>
  );
}
