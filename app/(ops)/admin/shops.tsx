import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell } from '../../../src/components/admin/AdminShell';
import { StatRow } from '../../../src/components/admin/Stats';
import { SHOP_CATEGORIES } from '../../../src/lib/review';
import { readableDbError } from '../../../src/lib/messages';
import { Cell, DataTable } from '../../../src/components/admin/Table';
import { Badge, Btn, Chip, Field, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { opsSetShopOpen } from '../../../src/lib/ops';
import { opsShops, type OpsShopRow } from '../../../src/lib/opsAdmin';

const REVIEW: Record<string, { label: string; tone: 'ok' | 'warn' | 'danger' }> = {
  approved: { label: 'معتمد', tone: 'ok' },
  pending: { label: 'مستني المراجعة', tone: 'warn' },
  rejected: { label: 'مرفوض', tone: 'danger' },
};

export default function AdminShops() {
  const [rows, setRows] = useState<OpsShopRow[]>([]);
  const [search, setSearch] = useState('');
  // محل تجريبي مش محل حقيقي: بيختفي افتراضيًا، والعدّاد بيقول كام واحد مخفي،
  // والأوبس تقدر تشيل الفلتر لما تحتاجه.
  const [showTest, setShowTest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (q = search) => {
    try {
      setError(null);
      setRows(await opsShops(q || null));
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل المحلات'));
    } finally {
      setLoading(false);
    }
  }, [search]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function toggle(shop: OpsShopRow) {
    setBusy(shop.id);
    try {
      await opsSetShopOpen(shop.id, !shop.is_open);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أفتح أو أقفل'));
    } finally {
      setBusy(null);
    }
  }

  const testCount = rows.filter((row) => row.is_test).length;
  const shownRows = showTest ? rows : rows.filter((row) => !row.is_test);
  const open = rows.filter((r) => r.is_open).length;
  const pending = rows.filter((r) => r.review_status === 'pending').length;

  return (
    <AdminShell title="المحلات" subtitle={`${shownRows.length} محل · ${open} فاتح دلوقتي${testCount > 0 ? ` · ${testCount} تجريبي مخفي` : ''}`} actions={<Btn label="تحديث" kind="secondary" small onPress={() => load()} />}>
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <StatRow
          items={[
            { label: 'محلات على المنصة', value: shownRows.length },
            { label: 'فاتح دلوقتي', value: open },
            { label: 'مستني المراجعة', value: pending, tone: pending > 0 ? 'alert' : undefined },
          ]}
        />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="دوّر باسم المحل" value={search} onChangeText={setSearch} />
        </View>
        <Btn label="دوّر" kind="secondary" onPress={() => load(search)} />
      </View>

      {testCount > 0 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Chip label={showTest ? 'التجريبي ظاهر' : 'التجريبي مخفي'} active={!showTest} onPress={() => setShowTest((v) => !v)} />
          <Text12 text={`${testCount} محل تجريبي`} />
        </View>
      ) : null}

      <DataTable<OpsShopRow>
        rows={shownRows}
        keyOf={(row) => row.id}
        empty={loading ? 'بتحممّل…' : 'مفيش محلات بالبحث ده.'}
        footer={<Text12 text={`${shownRows.length} محل`} />}
        columns={[
          { key: 'name', label: 'المحل', width: 230, render: (row) => <Cell strong>{row.name}</Cell> },
          { key: 'cat', label: 'النوع', width: 130, render: (row) => <Cell>{(SHOP_CATEGORIES.find((c) => c.id === row.category)?.ar ?? row.category) || ''}</Cell> },
          { key: 'review', label: 'الاعتماد', width: 140, render: (row) => <Badge label={REVIEW[row.review_status]?.label ?? row.review_status} tone={REVIEW[row.review_status]?.tone ?? 'warn'} /> },
          { key: 'open', label: 'الحالة', width: 110, render: (row) => <Badge label={row.is_open ? 'فاتح' : 'مقفول'} tone={row.is_open ? 'ok' : 'chip'} /> },
          { key: 'orders', label: 'أوردرات', width: 90, align: 'end', render: (row) => <Cell ltr>{String(row.orders_count)}</Cell> },
          { key: 'products', label: 'حاجات', width: 80, align: 'end', render: (row) => <Cell ltr>{String(row.products_count)}</Cell> },
          { key: 'rating', label: 'التقييم', width: 100, align: 'end', render: (row) => <Cell ltr>{row.rating_count ? `${row.rating_avg.toFixed(1)} (${row.rating_count})` : '—'}</Cell> },
          {
            key: 'act',
            label: '',
            width: 150,
            align: 'end',
            render: (row) => (
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', flex: 1 }}>
                <Btn label={row.is_open ? 'اقفل' : 'افتح'} kind={row.is_open ? 'secondary' : 'primary'} small busy={busy === row.id} onPress={() => toggle(row)} />
                <Btn label="التفاصيل" kind="secondary" small onPress={() => router.push(`/admin/shops/${row.id}` as never)} />
              </View>
            ),
          },
        ]}
      />
    </AdminShell>
  );
}

function Text12({ text }: { text: string }) {
  return <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.muted }}>{text}</Text>;
}
