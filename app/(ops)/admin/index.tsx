import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Cell, DataTable } from '../../../src/components/admin/Table';
import { Badge, Btn, Note, Tap } from '../../../src/components/ui';
import { Icon } from '../../../src/components/Icon';
import { Text } from '../../../src/components/Text';
import { color, radius, shadow, space } from '../../../src/design/tokens';

const styles = {
  boardCol: { flex: 1, minWidth: 260, backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: 14, ...shadow.card },
  boardRow: { gap: 2, paddingVertical: 9, borderTopWidth: 1, borderTopColor: color.line },
};
import { egp } from '../../../src/lib/format';
import { useI18n } from '../../../src/lib/i18n';
import { opsBoard } from '../../../src/lib/ops';
import { opsCouriers, opsLedger, opsOrders, opsShops, type OpsOrderRow } from '../../../src/lib/opsAdmin';

export default function AdminHome() {
  const { status: statusLabel } = useI18n();
  const [board, setBoard] = useState<any>(null);
  const [recent, setRecent] = useState<OpsOrderRow[]>([]);
  const [scale, setScale] = useState<{ shops: number; couriers: number; ledger: any[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [b, rows, shops, couriers, ledger] = await Promise.all([
        opsBoard(),
        opsOrders(null, null),
        opsShops(),
        opsCouriers(),
        opsLedger(),
      ]);
      setBoard(b);
      setRecent(rows.slice(0, 8));
      setScale({ shops: shops.length, couriers: couriers.length, ledger });
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل اللوحة'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const counts = board?.counts;
  const money = board?.money;
  const ledger: any[] = scale?.ledger ?? [];
  const sum = (fn: (row: any) => boolean) => ledger.filter(fn).reduce((total, row) => total + (row.amount_cents ?? 0), 0);
  const moved = sum(() => true);
  const paidShops = sum((row) => row.kind === 'courier_paid_shop');
  const paidCouriers = sum((row) => row.kind === 'courier_delivery_earning' && row.status === 'settled');

  return (
    <AdminShell
      // مفيش صفحتين إدارة بيتنافسوا: الشغل في /ops، والأرقام هنا. العنوان
      // بيقول كده صريح عشان اللي فاتح من تليفونه ما يتوهش بين اتنين.
      title="أرقام النهاردة"
      subtitle="المنصة والنهاردة والفلوس في مكان واحد"
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}>
      {error ? <Note tone="danger">{error}</Note> : null}

      <Group title="المنصة">
        <Kpi label="محلات مسجلة" value={String(scale?.shops ?? 0)} hint="كل المحلات على المنصة" />
        <Kpi label="مناديب مسجلين" value={String(scale?.couriers ?? 0)} hint="كل الحسابات" />
        <Kpi label="فلوس اتحركت" value={egp(moved)} hint="إجمالي اللي عدّى في الخزنة" />
        <Kpi label="اتدفع للمحلات" value={egp(paidShops)} hint="من المناديب للمحلات" />
        <Kpi label="اتدفع للمناديب" value={egp(paidCouriers)} hint="فلوس خرجت للمناديب" />
      </Group>

      <Group title="النهاردة">
        <Kpi label="اتسلّم النهاردة" value={String(counts?.delivered_today ?? 0)} tone="earned" hint="من أول اليوم" />
        {/* الرقم من نفس القايمة اللي تحت، عشان مايحصلش رقم بيقول ٣ وقايمة فيها ٢. */}
        <Kpi label="في الطريق" value={String((board?.on_the_road ?? []).length)} hint="مع المندوب دلوقتي" />
        <Kpi label="كاش في إيد المناديب" value={egp(money?.cash_in_hand_cents ?? 0)} tone="owed" hint="مستحق للمحلات" />
        <Kpi label="أرباح النهاردة" value={egp(money?.earnings_today_cents ?? 0)} tone="owed" hint="لسه ما اتصرفتش" />
      </Group>

      <Group title="محتاج تدخّل">
        <Kpi label="جاهز ومفيش مندوب" value={String((board?.ready ?? []).length)} tone={((board?.ready ?? []).length) > 0 ? 'alert' : 'neutral'} hint="محتاج إسناد" />
        <Kpi label="محتاج تدخّل" value={String(counts?.needs_help ?? 0)} tone={(counts?.needs_help ?? 0) > 0 ? 'alert' : 'neutral'} hint="طلبات رفعت إشارة" />
        <Kpi label="مستنية المحلات" value={String((counts?.placed ?? 0) + (counts?.confirmed ?? 0))} hint="المحل لسه ما أكّدش" />
      </Group>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start' }}>
        <BoardColumn
          title="جاهز ومفيش مندوب"
          tone={(board?.ready?.length ?? 0) > 0 ? 'alert' : 'plain'}
          empty="مفيش سلة مستنية مندوب."
          rows={(board?.ready ?? []).map((r: any) => ({
            key: r.order_id,
            code: r.code,
            line1: `${r.shops_count} محل · ${egp(r.total_cents)}`,
            line2: `مستنية ${r.waiting_minutes} دقيقة`,
            href: `/admin/order/${r.order_id}`,
          }))}
        />
        <BoardColumn
          title="في الطريق"
          empty="مفيش حاجة على الطريق."
          rows={(board?.on_the_road ?? []).map((r: any) => ({
            key: r.order_id,
            code: r.code,
            line1: r.courier_name ?? 'مندوب',
            line2: r.dropoff_address ?? '',
            href: `/admin/order/${r.order_id}`,
          }))}
        />
        <BoardColumn
          title="المناديب المتاحين"
          empty="مفيش مندوب متاح دلوقتي."
          rows={(board?.couriers ?? [])
            .filter((c: any) => c.is_available)
            .map((c: any) => ({
              key: c.profile_id,
              code: c.name,
              line1: `${c.active_stops}/${c.capacity_stops} سلة · ${c.deliveries_today} توصيلة النهاردة`,
              line2: `كاش معاه ${egp(c.cash_in_hand_cents)}`,
              href: `/admin/couriers/${c.profile_id}`,
            }))}
        />
      </View>

      <Section title="آخر الطلبات" action={{ label: 'كل الطلبات', href: '/admin/orders' }}>
        <DataTable<OpsOrderRow>
          rows={loading ? [] : recent}
          keyOf={(row) => row.id}
          onRowPress={(row) => router.push(`/admin/order/${row.id}` as never)}
          empty={loading ? 'بتحممّل…' : 'مفيش أوردرات لسه.'}
          columns={[
            { key: 'code', label: 'الكود', width: 96, render: (row) => <Cell strong ltr>#{row.code}</Cell> },
            {
              key: 'status',
              label: 'الحالة',
              width: 130,
              render: (row) => (
                <Badge
                  label={statusLabel(row.status)}
                  tone={row.status === 'delivered' ? 'ok' : row.needs_help ? 'danger' : row.status === 'cancelled' || row.status === 'failed' ? 'warn' : 'accent'}
                />
              ),
            },
            { key: 'shop', label: 'المحل', render: (row) => <Cell>{row.shops || '—'}</Cell> },
            { key: 'customer', label: 'العميل', render: (row) => <Cell>{row.customer_name ?? '—'}</Cell> },
            { key: 'courier', label: 'المندوب', width: 150, render: (row) => <Cell>{row.courier_name ?? 'لسه مفيش'}</Cell> },
            { key: 'total', label: 'الإجمالي', width: 120, align: 'end', render: (row) => <Cell strong>{egp(row.total_cents)}</Cell> },
          ]}
        />
      </Section>
    </AdminShell>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: color.faint, letterSpacing: 0.8 }}>{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{children}</View>
    </View>
  );
}

function BoardColumn({
  title,
  rows,
  empty,
  tone = 'plain',
}: {
  title: string;
  rows: { key: string; code: string; line1: string; line2?: string; href: string }[];
  empty: string;
  tone?: 'plain' | 'alert';
}) {
  return (
    <View style={styles.boardCol}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 10 }}>
        <Text style={{ fontSize: 13.5, fontWeight: '800', color: color.ink }}>{title}</Text>
        <View
          style={{
            minWidth: 22,
            height: 20,
            borderRadius: 10,
            paddingHorizontal: 7,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: tone === 'alert' ? color.primarySoft : color.bg,
          }}>
          <Text style={{ fontSize: 11, fontWeight: '800', color: tone === 'alert' ? color.primaryDark : color.muted }}>{rows.length}</Text>
        </View>
      </View>
      {rows.length === 0 ? (
        <Text style={{ fontSize: 12, color: color.muted, fontWeight: '600', paddingVertical: 14 }}>{empty}</Text>
      ) : (
        rows.slice(0, 6).map((row) => (
          <Tap key={row.key} onPress={() => router.push(row.href as never)} accessibilityLabel={row.code}>
            <View style={styles.boardRow}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: color.ink, writingDirection: 'ltr', textAlign: 'right' }}>{row.code}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.ink2 }} numberOfLines={1}>{row.line1}</Text>
              {row.line2 ? <Text style={{ fontSize: 11, fontWeight: '600', color: color.faint }} numberOfLines={1}>{row.line2}</Text> : null}
            </View>
          </Tap>
        ))
      )}
    </View>
  );
}

function Section({ title, action, children }: { title: string; action?: { label: string; href: string }; children: React.ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>{title}</Text>
        {action ? (
          <Tap onPress={() => router.push(action.href as never)} accessibilityLabel={action.label}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginInlineStart: 4 }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.ink2 }}>{action.label}</Text>
              <View style={{ transform: [{ rotate: '180deg' }] }}>
                <Icon name="chevron" size={14} color={color.faint} />
              </View>
            </View>
          </Tap>
        ) : null}
      </View>
      {children}
    </View>
  );
}
