import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Badge, Btn, Card, Field, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { opsZones, opsZoneSetCashLimit, type OpsZoneRow } from '../../../src/lib/opsAdmin';
import { NO_CASH_LIMIT_CENTS } from '../../../src/lib/zone';

export default function AdminZones() {
  const [rows, setRows] = useState<OpsZoneRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setError(null);
      setRows(await opsZones());
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل المناطق'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function save(id: string) {
    const raw = (draft[id] ?? '').trim();
    const pounds = Number(raw);
    if (!raw || Number.isNaN(pounds) || pounds <= 0) {
      setError('اكتب سقف بالجنيه أكبر من صفر.');
      return;
    }
    setBusy(id);
    try {
      await opsZoneSetCashLimit(id, Math.round(pounds * 100));
      setDraft((d) => ({ ...d, [id]: '' }));
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش نفع'));
    } finally {
      setBusy(null);
    }
  }

  const shops = rows.reduce((sum, z) => sum + z.shops_count, 0);
  const capped = rows.filter((z) => z.courier_cash_limit_cents < NO_CASH_LIMIT_CENTS).length;

  return (
    <AdminShell
      title="المناطق والمواعيد"
      subtitle={`${rows.length} منطقة · ${shops} محل`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="مناطق شغالة" value={String(rows.length)} hint="كل المناطق" />
        <Kpi label="محلات فيها" value={String(shops)} hint="مسجّلة على المنصة" />
        <Kpi label="عليها سقف نقدي" value={String(capped)} hint="الباقي مفيش عليه سقف" />
      </View>

      <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
        السقف النقدي هو أقصى فلوس يقدر المندوب يدفعها للمحلات قبل ما يستلم. مفيش سقف افتراضيًا،
        ولو حبيت تحدد سقف لمنطقة اكتبه بالجنيه.
      </Text>

      {loading ? (
        <Card><Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>بتحممّل…</Text></Card>
      ) : null}

      {rows.map((z) => (
        <Card key={z.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Text style={{ fontSize: 15.5, fontWeight: '800', color: color.ink, flexShrink: 1 }}>{z.name}</Text>
            <Badge
              label={z.courier_cash_limit_cents >= NO_CASH_LIMIT_CENTS ? 'مفيش سقف' : 'عليه سقف'}
              tone={z.courier_cash_limit_cents >= NO_CASH_LIMIT_CENTS ? 'chip' : 'ok'}
            />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>المواعيد</Text>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: color.ink2, writingDirection: 'ltr' }}>
                {`${String(z.opens_at).slice(0, 5)} — ${String(z.closes_at).slice(0, 5)}`}
              </Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>محلات</Text>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: color.ink2 }}>{String(z.shops_count)}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>السقف الحالي</Text>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: color.ink }}>
                {z.courier_cash_limit_cents >= NO_CASH_LIMIT_CENTS ? 'مفيش سقف' : egp(z.courier_cash_limit_cents)}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="سقف جديد بالجنيه"
                keyboardType="numeric"
                value={draft[z.id] ?? ''}
                onChangeText={(v) => setDraft((d) => ({ ...d, [z.id]: v }))}
              />
            </View>
            <Btn label="احفظ" kind="secondary" small busy={busy === z.id} onPress={() => save(z.id)} />
          </View>
        </Card>
      ))}
    </AdminShell>
  );
}
