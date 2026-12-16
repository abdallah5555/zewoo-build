import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Cell, DataTable, RowLink } from '../../../src/components/admin/Table';
import { Badge, Btn, Field, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { opsCustomers, type OpsCustomerRow } from '../../../src/lib/opsAdmin';
import { opsConfirmNumber } from '../../../src/lib/ops';

export default function AdminCustomers() {
  const [rows, setRows] = useState<OpsCustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // الطابور: الأرقام اللي لسه ما اتأكدتش. عميل جديد مش بيقدر يطلب قبل التأكيد،
  // فالقايمة كلها مش مفيدة لو مش قادرين نشوف اللي مستني منهم.
  const [onlyUnconfirmed, setOnlyUnconfirmed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (q = search) => {
    try {
      setError(null);
      setRows(await opsCustomers(q || null));
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل العملاء'));
    } finally {
      setLoading(false);
    }
  }, [search]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const confirmed = rows.filter((r) => r.number_confirmed).length;
  const unconfirmed = rows.length - confirmed;
  const shown = onlyUnconfirmed ? rows.filter((r) => !r.number_confirmed) : rows;

  async function confirmNumber(row: OpsCustomerRow) {
    setBusyId(row.id);
    try {
      await opsConfirmNumber(row.id, true);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش نفع'));
    } finally {
      setBusyId(null);
    }
  }
  const spend = rows.reduce((s, r) => s + r.spend_cents, 0);

  return (
    <AdminShell title="العملاء" subtitle={`${rows.length} عميل · ${confirmed} رقم متأكد`} actions={<Btn label="تحديث" kind="secondary" small onPress={() => load()} />}>
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="عملاء" value={String(rows.length)} hint="كل الحسابات" />
        <Kpi label="رقم متأكد" value={String(confirmed)} hint="اتأكد من واتساب أو مكالمة" />
        <Kpi label="إجمالي صرفهم" value={egp(spend)} hint="كل الأوردرات" />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="دوّر بالاسم أو الرقم" value={search} onChangeText={setSearch} />
        </View>
        <Btn label="دوّر" kind="secondary" onPress={() => load(search)} />
        <Btn
          label={onlyUnconfirmed ? `كل العملاء (${rows.length})` : `الرقم لسه (${unconfirmed})`}
          kind={onlyUnconfirmed ? 'primary' : 'ghost'}
          onPress={() => setOnlyUnconfirmed((v) => !v)}
        />
      </View>

      <DataTable<OpsCustomerRow>
        rows={shown}
        keyOf={(row) => row.id}
        empty={loading ? 'بتحممّل…' : onlyUnconfirmed ? 'كل الأرقام متأكدة.' : 'مفيش عملاء بالبحث ده.'}
        footer={<Text style={{ fontSize: 11.5, fontWeight: '700', color: color.muted }}>{rows.length} عميل</Text>}
        columns={[
          {
            key: 'name',
            label: 'العميل',
            width: 230,
            render: (row) => (
              <View style={{ gap: 1 }}>
                <Cell strong>{row.full_name ?? '—'}</Cell>
                <Text style={{ fontSize: 11, fontWeight: '600', color: color.faint, writingDirection: 'ltr', textAlign: 'right' }}>{row.phone ?? '—'}</Text>
              </View>
            ),
          },
          { key: 'conf', label: 'الرقم', width: 130, render: (row) => <Badge label={row.number_confirmed ? 'متأكد' : 'لسه'} tone={row.number_confirmed ? 'ok' : 'chip'} /> },
          { key: 'orders', label: 'أوردرات', width: 100, align: 'end', render: (row) => <Cell ltr>{String(row.orders_count)}</Cell> },
          { key: 'delivered', label: 'اتسلّم', width: 100, align: 'end', render: (row) => <Cell ltr>{String(row.delivered_count)}</Cell> },
          { key: 'spend', label: 'صرف', width: 130, align: 'end', render: (row) => <Cell strong>{egp(row.spend_cents)}</Cell> },
          { key: 'rating', label: 'التقييم', width: 110, align: 'end', render: (row) => <Cell ltr>{row.rating_count ? `${row.rating_avg.toFixed(1)} (${row.rating_count})` : '—'}</Cell> },
          {
            key: 'act',
            label: '',
            width: 210,
            align: 'end',
            render: (row) => (
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 10 }}>
                {row.number_confirmed ? null : (
                  <Btn
                    label="أكّد"
                    small
                    busy={busyId === row.id}
                    onPress={() => confirmNumber(row)}
                  />
                )}
                <RowLink label="التفاصيل" onPress={() => router.push(`/admin/customers/${row.id}` as never)} />
              </View>
            ),
          },
        ]}
      />
    </AdminShell>
  );
}
