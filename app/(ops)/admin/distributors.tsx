import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Field, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { readableDbError } from '../../../src/lib/messages';
import { bpsPercent } from '../../../src/lib/fleet';
import { opsDistributors, opsMarkDistributorPaid, type OpsDistributor } from '../../../src/lib/distributors';

/** الموزّعين: كل واحد بكوده ونسبته وناسه ومستحقه، وزر «تم الدفع». */
export default function AdminDistributors() {
  const [rows, setRows] = useState<OpsDistributor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setRows(await opsDistributors());
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function pay(id: string) {
    const raw = (drafts[id] ?? '').trim();
    const n = Number(raw);
    if (Number.isNaN(n) || n <= 0) {
      setError('اكتب مبلغ صحيح بالجنيه.');
      return;
    }
    setError(null);
    setBusy(id);
    try {
      await opsMarkDistributorPaid(id, Math.round(n * 100), 'دفعة من صفحة الموزّعين');
      setDrafts((d) => ({ ...d, [id]: '' }));
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  const totalDue = rows.reduce((sum, r) => sum + (r.earnings?.total_cents ?? 0), 0);

  return (
    <AdminShell title="الموزّعين" subtitle={`${rows.length} موزّع`} actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}>
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="موزّعين" value={String(rows.length)} hint="كود لكل واحد" />
        <Kpi label="مستحق" value={egp(totalDue)} hint="يبدأ ١ مارس" tone="owed" />
      </View>

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
          الموزّع بياخد ٧٠٪ من نصيبنا على أوردرات الناس اللي جابهم، و٢٠٪ من اشتراك محلاتهم. كله مقفول
          للدفع لحد ١ مارس، والزر بيسجل تاريخ ومبلغ الدفعة ويبان هنا.
        </Text>
      </Card>

      {!loading && rows.length === 0 ? <Note>مفيش موزّعين لسه.</Note> : null}

      {rows.map((d) => (
        <Card key={d.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 14.5, fontWeight: '800', color: color.ink }} numberOfLines={1}>
                {d.display_name?.trim() || d.code}
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }} numberOfLines={1}>
                كود {d.code} · {d.profile_phone ?? ''}
              </Text>
            </View>
            <Badge label={d.is_active ? 'شغال' : 'موقوف'} tone={d.is_active ? 'ok' : 'danger'} />
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>من الأوردرات</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{bpsPercent(d.order_share_bps)}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>من الاشتراك</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{bpsPercent(d.subscription_share_bps)}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>ناسه</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{d.people}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>مستحقه</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{egp(d.earnings?.total_cents ?? 0)}</Text>
              {d.earnings?.payable ? null : (
                <Text style={{ fontSize: 11, fontWeight: '600', color: color.muted }}>يبدأ ١ مارس</Text>
              )}
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>اتدفع</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{egp(d.paid_total_cents)}</Text>
              {d.last_paid_at ? (
                <Text style={{ fontSize: 11, fontWeight: '600', color: color.muted }}>
                  آخر دفعة {egp(d.last_paid_cents ?? 0)} · {new Date(d.last_paid_at).toLocaleDateString('ar-EG')}
                </Text>
              ) : null}
            </View>
          </View>

          {d.people_names && d.people_names.length > 0 ? (
            <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }}>
              {`الناس: ${d.people_names.slice(0, 8).join(' · ')}${d.people_names.length > 8 ? ` و${d.people_names.length - 8} كمان` : ''}`}
            </Text>
          ) : (
            <Text style={{ fontSize: 12, fontWeight: '600', color: color.faint }}>لسه محدش جاله.</Text>
          )}

          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="المبلغ المدفوع (جنيه)"
                value={drafts[d.id] ?? ''}
                onChangeText={(v) => setDrafts((s) => ({ ...s, [d.id]: v }))}
                keyboardType="numeric"
                placeholder="0"
              />
            </View>
            <Btn label="تم الدفع" small busy={busy === d.id} disabled={!(drafts[d.id] ?? '').trim()} onPress={() => pay(d.id)} />
          </View>
        </Card>
      ))}
    </AdminShell>
  );
}
