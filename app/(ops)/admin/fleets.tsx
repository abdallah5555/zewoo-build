import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { bpsPercent, opsFleets, type OpsFleets } from '../../../src/lib/fleet';
import { readableDbError } from '../../../src/lib/messages';

function when(iso: string): string {
  return new Date(iso).toLocaleDateString('ar-EG', { dateStyle: 'medium' });
}

export default function AdminFleets() {
  const [data, setData] = useState<OpsFleets | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await opsFleets());
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const fleets = data?.fleets ?? [];
  const drivers = fleets.reduce((sum, row) => sum + row.drivers, 0);
  const orders = fleets.reduce((sum, row) => sum + row.delivered_orders, 0);

  return (
    <AdminShell
      title="الأساطيل"
      subtitle={`${fleets.length} أسطول`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="أساطيل" value={String(fleets.length)} hint="كابتن واحد لكل أسطول" />
        <Kpi label="مناديب في الأساطيل" value={String(drivers)} hint="مندوب في أسطول واحد بس" />
        <Kpi label="أوردرات متسلّمة" value={String(orders)} hint="من كل الأساطيل" />
        <Kpi label="نسبة المنصة" value={bpsPercent(data?.platform_commission_bps ?? 0)} hint="من كل أوردر" tone="earned" />
      </View>

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
          الكابتن بيسجل مناديبه بنفسه وبيحدد نسبته. الأرقام اللي بتظهر هنا محسوبة من الأوردرات المتسلّمة، ومفيش أي خصم أو تحويل فلوس بيحصل من الشاشة دي.
        </Text>
      </Card>

      {!loading && fleets.length === 0 ? <Note>مفيش أساطيل لسه.</Note> : null}

      {fleets.map((fleet) => (
        <Card key={fleet.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 14.5, fontWeight: '800', color: color.ink }} numberOfLines={1}>
                {fleet.name?.trim() || 'أسطول بدون اسم'}
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }} numberOfLines={1}>
                {fleet.captain_name?.trim() || 'كابتن'} · {fleet.captain_phone ?? ''}
              </Text>
            </View>
            <Badge label={fleet.is_active ? 'شغال' : 'موقوف'} tone={fleet.is_active ? 'ok' : 'danger'} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>نسبته</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{bpsPercent(fleet.commission_bps)}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>مناديب</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{fleet.drivers}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>أوردرات</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{fleet.delivered_orders}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>اتعمل</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: color.muted }}>{when(fleet.created_at)}</Text>
            </View>
          </View>
        </Card>
      ))}
    </AdminShell>
  );
}
