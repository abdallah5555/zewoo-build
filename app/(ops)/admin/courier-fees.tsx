import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Field, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { egp, egpToCents, ltrText } from '../../../src/lib/format';
import { readableDbError } from '../../../src/lib/messages';
import {
  opsCourierFees,
  opsRecordCourierFeePayment,
  type OpsCourierFee,
} from '../../../src/lib/courierFees';

/**
 * تحصيل مصاريف الخدمة من المناديب.
 *
 * المندوب بيدفع كاش للإدارة (مفيش دفع داخل التطبيق)، والأوبس بتسجّل المبلغ
 * هنا. السيرفر بيرفض أي مبلغ أكبر من المستحق، وبيقفل الاستقبال عند -100
 * جنيه ويفتحه لما يدفع 50. الشاشة مش بتحسب حاجة — بتعرض وبتسجّل.
 */
export default function AdminCourierFees() {
  const [rows, setRows] = useState<OpsCourierFee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setRows(await opsCourierFees());
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function pay(row: OpsCourierFee) {
    const raw = (drafts[row.profile_id] ?? '').trim();
    const cents = egpToCents(raw);
    if (!cents || cents <= 0) {
      setError('اكتب المبلغ اللي اتحصّل بالجنيه.');
      return;
    }
    if (cents > row.due_cents) {
      setError(`المستحق على ${row.name ?? row.phone} هو ${egp(row.due_cents)} بس.`);
      return;
    }
    setError(null);
    setBusy(row.profile_id);
    try {
      await opsRecordCourierFeePayment(row.profile_id, cents, 'تحصيل مصاريف الخدمة');
      setNotice(`اتسجّل ${egp(cents)} من ${row.name ?? row.phone}.`);
      setDrafts((prev) => ({ ...prev, [row.profile_id]: '' }));
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  const totalDue = rows.reduce((sum, row) => sum + row.due_cents, 0);
  const blockedCount = rows.filter((row) => row.blocked).length;

  return (
    <AdminShell title="مصاريف المناديب">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Kpi label="إجمالي المستحق" value={egp(totalDue)} tone="owed" />
        <Kpi label="مناديب عليهم مستحق" value={String(rows.length)} />
        <Kpi label="موقوفين" value={String(blockedCount)} tone={blockedCount ? 'alert' : 'neutral'} />
      </View>

      {error ? <Note tone="danger">{error}</Note> : null}
      {notice ? <Note tone="ok">{notice}</Note> : null}

      {loading ? (
        <Card>
          <Text>بنحمّل…</Text>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <Text style={{ color: color.faint }}>مفيش مندوب عليه مستحق دلوقتي.</Text>
        </Card>
      ) : (
        rows.map((row) => (
          <Card key={row.profile_id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontWeight: '700' }}>
                {row.name?.trim() || ltrText(row.phone ?? '')}
              </Text>
              {row.blocked ? <Badge label="موقوف" tone="danger" /> : null}
            </View>
            <Text style={{ color: color.faint, fontSize: 12 }}>
              {`${ltrText(row.phone ?? '')} · اتحسب ${egp(row.accrued_cents)} · دفع ${egp(row.paid_cents)}`}
              {row.gifts_cents > 0 ? ` · هدايا ${egp(row.gifts_cents)}` : ''}
            </Text>
            <Text style={{ fontWeight: '700', marginTop: 6 }}>{`الباقي: ${egp(row.due_cents)}`}</Text>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end', marginTop: 8 }}>
              <View style={{ flex: 1 }}>
                <Field
                  label="المبلغ اللي اتحصّل (جنيه)"
                  value={drafts[row.profile_id] ?? ''}
                  onChangeText={(value) =>
                    setDrafts((prev) => ({ ...prev, [row.profile_id]: value }))
                  }
                  keyboardType="decimal-pad"
                  placeholder={String(Math.round(row.due_cents / 100))}
                />
              </View>
              <Btn
                label="سجّل دفع"
                onPress={() => pay(row)}
                busy={busy === row.profile_id}
                small
              />
            </View>
          </Card>
        ))
      )}
    </AdminShell>
  );
}
