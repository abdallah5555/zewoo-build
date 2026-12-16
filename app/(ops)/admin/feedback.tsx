import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Chip, Note, P } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color, space } from '../../../src/design/tokens';
import { listFeedback, type FeedbackRow, type ReportType } from '../../../src/lib/errorReport';

const TYPES: { key: ReportType; label: string }[] = [
  { key: 'suggestion', label: 'الاقتراحات' },
  { key: 'problem', label: 'المشاكل' },
];

/** كل اللي الناس بعتته من «كلّمنا»، الأحدث الأول. */
export default function AdminFeedback() {
  const [type, setType] = useState<ReportType>('suggestion');
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setRows(await listFeedback(type));
    setLoading(false);
  }, [type]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <AdminShell
      title="كلّمنا"
      subtitle="اللي الناس بعتته من داخل التطبيق"
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {TYPES.map((item) => (
          <Chip key={item.key} label={item.label} active={type === item.key} onPress={() => setType(item.key)} />
        ))}
      </View>

      {loading ? <P muted>بتحممّل…</P> : null}
      {!loading && rows.length === 0 ? (
        <Note>{type === 'suggestion' ? 'مفيش اقتراحات لسه.' : 'مفيش مشاكل متسجلة.'}</Note>
      ) : null}

      {rows.map((row) => (
        <Card key={row.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <Badge label={row.role ?? '—'} tone="chip" />
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted }}>
              {new Date(row.created_at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}
            </Text>
          </View>
          {row.note ? <Text style={{ fontSize: 14, fontWeight: '600', color: color.ink, marginTop: 6 }}>{row.note}</Text> : null}
          <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.faint, marginTop: 6 }}>
            {`${row.screen ?? '—'} · نسخة ${row.app_version ?? '—'} · ${row.runtime_version ?? '—'}`}
          </Text>
        </Card>
      ))}
    </AdminShell>
  );
}
