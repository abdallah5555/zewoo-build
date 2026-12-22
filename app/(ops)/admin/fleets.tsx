import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Field, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { bpsPercent, opsFleets, opsSetFleetRate, type OpsFleets } from '../../../src/lib/fleet';
import { egp } from '../../../src/lib/format';
import { readableDbError } from '../../../src/lib/messages';

function when(iso: string): string {
  return new Date(iso).toLocaleDateString('ar-EG', { dateStyle: 'medium' });
}

export default function AdminFleets() {
  const [data, setData] = useState<OpsFleets | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // مسودة النسبة لكل أسطول: الإدارة هي اللي بتكتب النسبة الفعّالة.
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [savingRate, setSavingRate] = useState<string | null>(null);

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

  async function saveFleetRate(fleetId: string) {
    const raw = (rateDrafts[fleetId] ?? '').trim();
    const n = Number(raw);
    if (Number.isNaN(n) || n < 0 || n > 50) {
      setError('اكتب نسبة بين ٠ و٥٠.');
      return;
    }
    setError(null);
    setSavingRate(fleetId);
    try {
      await opsSetFleetRate(fleetId, Math.round(n * 100));
      setRateDrafts((d) => ({ ...d, [fleetId]: '' }));
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setSavingRate(null);
    }
  }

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
        <Kpi label="طلبات متسلّمة" value={String(orders)} hint="من كل الأساطيل" />
        <Kpi label="نسبة المنصة" value={bpsPercent(data?.platform_commission_bps ?? 0)} hint="من كل طلب" tone="earned" />
      </View>

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
          الكابتن بيطلب نسبته، وإنت اللي بتعتمدها هنا — النسبة الفعّالة هي اللي بتتطبق على مناديب الأسطول ده بس،
          من لحظة التسليم، وبسقف أجر المشوار. «اتخصم منهم» هو إجمالي نصيب الأسطول اللي اتسجل على مناديبه.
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
              {/* الاسم والرقم في سطر واحد كانوا بيتقصّوا عند ٣٢٠ (٢١٤ و١٩٧ محتاجين،
                  ١٩٤ متاحة). سطرين بدل «كابتن مصطفى الجندي · +2015990004…». */}
              <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }} numberOfLines={2}>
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
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>طلبات</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{fleet.delivered_orders}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>اتخصم منهم</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{egp(fleet.cut_total_cents)}</Text>
              <Text style={{ fontSize: 11, fontWeight: '600', color: color.muted }}>{fleet.cuts_count} مشوار</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>اتعمل</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: color.muted }}>{when(fleet.created_at)}</Text>
            </View>
          </View>
          {fleet.request_bps != null ? (
            <Note tone="warn">الكابتن طلب نسبة {bpsPercent(fleet.request_bps)} — مستنية اعتمادك.</Note>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="النسبة الفعّالة ٪"
                value={rateDrafts[fleet.id] ?? ''}
                onChangeText={(v) => setRateDrafts((d) => ({ ...d, [fleet.id]: v }))}
                keyboardType="numeric"
                placeholder={String(fleet.commission_bps / 100)}
              />
            </View>
            <Btn
              label="اعتمد"
              small
              busy={savingRate === fleet.id}
              disabled={!(rateDrafts[fleet.id] ?? '').trim()}
              onPress={() => saveFleetRate(fleet.id)}
            />
          </View>
        </Card>
      ))}
    </AdminShell>
  );
}
