import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Cell, DataTable } from '../../../src/components/admin/Table';
import { Badge, Btn, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color, money, radius, shadow } from '../../../src/design/tokens';
import { egp, orderCode } from '../../../src/lib/format';
import {
  opsLedger,
  opsMarkRefundReturned,
  opsRefunds,
  type OpsLedgerRow,
  type OpsRefunds,
} from '../../../src/lib/opsAdmin';

const KIND_AR: Record<string, string> = {
  courier_paid_shop: 'المندوب دفع للمحل',
  courier_collected_customer: 'المندوب قبض من العميل',
  courier_collected_delivery: 'أجرة التوصيل اتقبضت',
  courier_delivery_earning: 'أرباح مندوب',
  courier_cancelled_debt: 'مديونية أوردر ملغي',
};

function dayOf(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function AdminMoney() {
  const [rows, setRows] = useState<OpsLedgerRow[]>([]);
  const [refunds, setRefunds] = useState<OpsRefunds | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [ledger, ref] = await Promise.all([opsLedger(), opsRefunds()]);
      setRows(ledger);
      setRefunds(ref);
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل الفلوس'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function markReturned(orderShopId: string) {
    setBusy(orderShopId);
    try { await opsMarkRefundReturned(orderShopId); await load(); }
    catch (e: any) { setError(readableDbError(e?.message ?? 'مش نفع')); }
    finally { setBusy(null); }
  }

  const openShops = rows.filter((r) => r.kind === 'courier_paid_shop' && r.status === 'open').reduce((s, r) => s + r.amount_cents, 0);
  const openEarnings = rows.filter((r) => r.kind === 'courier_delivery_earning' && r.status === 'open').reduce((s, r) => s + r.amount_cents, 0);
  const owedRefunds = (refunds?.owed ?? []).reduce((s, r) => s + r.amount_cents, 0);

  return (
    <AdminShell title="الفلوس" subtitle="اللي ماشي في الخزنة، واللي لسه مستحق" actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}>
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="مستحق للمحلات" value={egp(openShops)} tone="owed" hint="دفعه المناديب ولسه ما رجعش" />
        <Kpi label="أرباح مناديب مستحقة" value={egp(openEarnings)} tone="owed" hint="لسه ما اتصرفتش" />
        <Kpi label="مرتجعات للعملاء" value={egp(owedRefunds)} tone={owedRefunds > 0 ? 'alert' : 'neutral'} hint={`${refunds?.owed.length ?? 0} حالة`} />
        <Kpi label="حركات في الخزنة" value={String(rows.length)} hint="كل القيود" />
      </View>

      {(refunds?.owed.length ?? 0) > 0 ? (
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>مرتجعات محتاجة ترجيع</Text>
          {refunds!.owed.map((r) => (
            <View key={r.order_shop_id} style={styles.refundRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 13.5, fontWeight: '700', color: color.ink }}>
                  {r.shop_name ?? '—'} · {orderCode(r.code)}
                </Text>
                <Text style={{ fontSize: 11.5, color: color.muted, fontWeight: '600' }}>
                  {r.customer_name ?? '—'} · {r.wallet_number ?? 'مفيش محفظة'}
                </Text>
              </View>
              <Text style={{ fontSize: 14, fontWeight: '800', color: money.owed }}>{egp(r.amount_cents)}</Text>
              <Btn label="رجعت" kind="secondary" small busy={busy === r.order_shop_id} onPress={() => markReturned(r.order_shop_id)} />
            </View>
          ))}
        </View>
      ) : null}

      <DataTable<OpsLedgerRow>
        rows={rows}
        keyOf={(row) => row.id}
        empty={loading ? 'بتحممّل…' : 'مفيش حركات في الخزنة.'}
        footer={<Text style={{ fontSize: 11.5, fontWeight: '700', color: color.muted }}>{rows.length} حركة</Text>}
        columns={[
          { key: 'kind', label: 'الحركة', width: 220, render: (row) => <Cell strong>{KIND_AR[row.kind] ?? row.kind}</Cell> },
          { key: 'order', label: 'الأوردر', width: 110, render: (row) => <Cell ltr>{row.order_code ? `#${row.order_code}` : '—'}</Cell> },
          { key: 'shop', label: 'المحل', render: (row) => <Cell>{row.shop_name ?? '—'}</Cell> },
          { key: 'courier', label: 'المندوب', render: (row) => <Cell>{row.courier_name ?? '—'}</Cell> },
          {
            key: 'amount',
            label: 'المبلغ',
            width: 130,
            align: 'end',
            render: (row) => (
              <Text style={{ fontSize: 13, fontWeight: '700', color: row.status === 'open' ? money.owed : money.neutral }}>
                {egp(row.amount_cents)}
              </Text>
            ),
          },
          { key: 'status', label: 'الحالة', width: 110, render: (row) => <Badge label={row.status === 'open' ? 'مفتوح' : 'اتسوّى'} tone={row.status === 'open' ? 'warn' : 'ok'} /> },
          { key: 'at', label: 'التاريخ', width: 120, align: 'end', render: (row) => <Cell ltr>{dayOf(row.created_at)}</Cell> },
        ]}
      />
    </AdminShell>
  );
}

const styles = {
  refundRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 14, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, paddingHorizontal: 16, paddingVertical: 12, ...shadow.card },
};
