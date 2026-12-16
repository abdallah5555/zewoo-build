import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Cell, DataTable } from '../../../src/components/admin/Table';
import { Badge, Btn, Chip, Field, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { useI18n } from '../../../src/lib/i18n';
import { opsOrders, type OpsOrderRow } from '../../../src/lib/opsAdmin';

const STATUSES = [
  { key: '', label: 'الكل' },
  { key: 'placed', label: 'اتعمل' },
  { key: 'confirmed', label: 'اتأكد' },
  { key: 'ready', label: 'جاهز' },
  { key: 'assigned', label: 'مع مندوب' },
  { key: 'picking_up', label: 'بيستلم' },
  { key: 'delivering', label: 'في الطريق' },
  { key: 'delivered', label: 'اتسلّم' },
  { key: 'cancelled', label: 'اتلغى' },
  { key: 'failed', label: 'فشل' },
];

export default function AdminOrders() {
  const { status: statusLabel } = useI18n();
  const [rows, setRows] = useState<OpsOrderRow[]>([]);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (nextStatus = status, nextSearch = search) => {
    try {
      setError(null);
      setLoading(true);
      setRows(await opsOrders(nextStatus || null, nextSearch || null));
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل الطلبات'));
    } finally {
      setLoading(false);
    }
  }, [status, search]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const shown = rows.length;
  const active = STATUSES.find((s) => s.key === status)?.label ?? 'الكل';

  return (
    <AdminShell
      title="الطلبات"
      subtitle={`${active} · ${shown} طلب`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={() => load()} />}>
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field
            label="دوّر بكود الأوردر أو اسم العميل أو رقمه"
            placeholder="كود الأوردر أو اسم العميل أو رقم التليفون"
            value={search}
            onChangeText={setSearch}
            returnKeyType="search"
            onSubmitEditing={() => load(status, search)}
          />
        </View>
        <Btn label="دوّر" kind="secondary" onPress={() => load(status, search)} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
        {STATUSES.map((s) => (
          <Chip
            key={s.key || 'all'}
            label={s.label}
            active={status === s.key}
            onPress={() => { setStatus(s.key); load(s.key, search); }}
          />
        ))}
      </ScrollView>

      <DataTable<OpsOrderRow>
        rows={rows}
        keyOf={(row) => row.id}
        onRowPress={(row) => router.push(`/admin/order/${row.id}` as never)}
        empty={loading ? 'بتحممّل…' : 'مفيش أوردرات بالفلتر ده.'}
        footer={
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.muted }}>
            {shown} صف · اضغط على أي صف تفتح تفاصيله
          </Text>
        }
        columns={[
          { key: 'code', label: 'الكود', width: 92, render: (row) => <Cell strong ltr>#{row.code}</Cell> },
          {
            key: 'status',
            label: 'الحالة',
            width: 124,
            render: (row) => (
              <Badge
                label={statusLabel(row.status)}
                tone={row.status === 'delivered' ? 'ok' : row.needs_help ? 'danger' : row.status === 'cancelled' || row.status === 'failed' ? 'warn' : 'accent'}
              />
            ),
          },
          { key: 'shop', label: 'المحل', render: (row) => <Cell>{row.shops || '—'}</Cell> },
          { key: 'customer', label: 'العميل', width: 160, render: (row) => <Cell>{row.customer_name ?? '—'}</Cell> },
          { key: 'phone', label: 'الرقم', width: 130, render: (row) => <Cell ltr>{row.customer_phone ?? '—'}</Cell> },
          { key: 'courier', label: 'المندوب', width: 150, render: (row) => <Cell>{row.courier_name ?? 'لسه مفيش'}</Cell> },
          { key: 'items', label: 'حاجات', width: 80, align: 'end', render: (row) => <Cell ltr>{String(row.items_count)}</Cell> },
          { key: 'total', label: 'الإجمالي', width: 120, align: 'end', render: (row) => <Cell strong>{egp(row.total_cents)}</Cell> },
        ]}
      />
    </AdminShell>
  );
}
