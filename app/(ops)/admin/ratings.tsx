import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Badge, Btn, Card, Note } from '../../../src/components/ui';
import { RowLink } from '../../../src/components/admin/Table';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { opsRatings, type OpsRatingRow } from '../../../src/lib/opsAdmin';

const KIND_LABEL: Record<string, string> = { courier: 'مندوب', shop: 'محل', customer: 'عميل' };

export default function AdminRatings() {
  const [rows, setRows] = useState<OpsRatingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<string>('all');

  const load = useCallback(async () => {
    try {
      setError(null);
      setRows(await opsRatings());
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل التقييمات'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const shown = kind === 'all' ? rows : rows.filter((r) => r.kind === kind);
  const avg = rows.length ? rows.reduce((sum, r) => sum + r.stars, 0) / rows.length : 0;
  const low = rows.filter((r) => r.stars <= 2).length;

  return (
    <AdminShell
      title="التقييمات"
      subtitle={`${rows.length} تقييم · متوسط ${rows.length ? avg.toFixed(1) : '—'}`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="كل التقييمات" value={String(rows.length)} hint="مندوبين ومحلات وعملاء" />
        <Kpi label="المتوسط" value={rows.length ? avg.toFixed(1) : '—'} hint="من 5 نجوم" />
        <Kpi label="نجمتين أو أقل" value={String(low)} tone={low ? 'alert' : 'neutral'} hint="محتاجة متابعة" />
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[['all', 'الكل'], ['courier', 'مندوبين'], ['shop', 'محلات'], ['customer', 'عملاء']].map(([key, label]) => (
          <Btn
            key={key}
            label={label}
            kind={kind === key ? 'primary' : 'secondary'}
            small
            onPress={() => setKind(key)}
          />
        ))}
      </View>

      {loading ? (
        <Card><Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>بتحممّل…</Text></Card>
      ) : null}
      {!loading && shown.length === 0 ? (
        <Card><Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>مفيش تقييمات لسه.</Text></Card>
      ) : null}

      {shown.map((r, i) => (
        <Card key={`${r.kind}-${r.order_id}-${i}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: color.ink, flexShrink: 1 }}>
              {`${KIND_LABEL[r.kind] ?? r.kind} · ${r.target_name ?? '—'}`}
            </Text>
            <Badge label={`${r.stars} نجوم`} tone={r.stars >= 4 ? 'ok' : r.stars >= 3 ? 'warn' : 'danger'} />
          </View>
          <Text style={{ fontSize: 12, fontWeight: '600', color: color.faint }}>
            {`من ${r.rater_name ?? '—'} · ${r.created_at?.slice(0, 10) ?? ''}`}
          </Text>
          {r.note ? <Text style={{ fontSize: 13, fontWeight: '600', color: color.ink2, lineHeight: 21 }}>{r.note}</Text> : null}
          {r.order_id ? <RowLink label={`التفاصيل · ${r.order_code ?? ''}`} onPress={() => router.push(`/admin/order/${r.order_id}` as any)} /> : null}
        </Card>
      ))}
    </AdminShell>
  );
}
