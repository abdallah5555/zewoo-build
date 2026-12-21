import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Btn, Card, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { readableDbError } from '../../../src/lib/messages';
import { opsOpenDebts } from '../../../src/lib/opsAdmin';

type DebtRow = {
  id: string;
  customer_phone: string | null;
  customer_name: string | null;
  order_code: string | null;
  original_cents: number;
  remaining_cents: number;
  installments_left: number;
  created_at: string;
};

/** العربي مابيقولش «2 أوردر»: واحد/اتنين/٣-١٠/١١ وطالع لكل صيغة. */
function installmentsLeft(n: number): string {
  if (n <= 0) return 'خلص';
  if (n === 1) return 'فاضل أوردر واحد';
  if (n === 2) return 'فاضل أوردرين';
  if (n <= 10) return `فاضل ${n} أوردرات`;
  return `فاضل ${n} أوردر`;
}

/** ديون العملاء اللي مردوش: قراءة بس. مفيش أي تصفية من الشاشة. */
export default function AdminDebts() {
  const [rows, setRows] = useState<DebtRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setRows(await opsOpenDebts());
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const total = rows.reduce((sum, r) => sum + r.remaining_cents, 0);

  return (
    <AdminShell
      title="ديون العملاء"
      subtitle={`${rows.length} دين مفتوح`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="ديون مفتوحة" value={String(rows.length)} hint="عميل مردش بعد الكاش" />
        <Kpi label="إجمالي الباقي" value={egp(total)} hint="بيتحصل كاش مع الأوردرين الجايين" tone="owed" />
      </View>

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
          الدين بيتقسم على أول أوردرين للعميل، وبيتحصل كاش مع التوصيل. نصيب المندوب الأصلي بيتسجل
          «مستحق — هيتحول لمحفظته ١ مارس». مفيش تصفية أو تعويض من الشاشة دي، ومفيش منع للعميل من الطلب.
        </Text>
      </Card>

      {!loading && rows.length === 0 ? <Note>مفيش ديون مفتوحة.</Note> : null}

      {rows.map((row) => (
        <Card key={row.id}>
          <Text style={{ fontSize: 14.5, fontWeight: '800', color: color.ink }}>
            {row.customer_name?.trim() || row.customer_phone || 'عميل'}
          </Text>
          <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }}>
            أوردر {row.order_code ?? '—'} · {row.customer_phone ?? ''}
          </Text>
          <Text style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>
            الباقي {egp(row.remaining_cents)} من {egp(row.original_cents)} · {installmentsLeft(row.installments_left)}
          </Text>
        </Card>
      ))}
    </AdminShell>
  );
}
