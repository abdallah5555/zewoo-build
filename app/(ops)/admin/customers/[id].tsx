import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { AdminShell } from '../../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../../src/lib/messages';
import { Badge, Btn, Card, Divider, H2, Loading, Note, P, Row } from '../../../../src/components/ui';
import { egp, orderCode } from '../../../../src/lib/format';
import { opsCustomerDetail } from '../../../../src/lib/opsAdmin';
import { opsConfirmNumber } from '../../../../src/lib/ops';
import { useI18n } from '../../../../src/lib/i18n';

export default function AdminCustomerDetail() {
  const { status } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setD(await opsCustomerDetail(String(id)));
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل العميل'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) return <Loading label="بتحممّل" />;
  const p = d?.profile ?? {};

  return (
    <AdminShell
      title={p.full_name ?? 'عميل'}
      subtitle={p.phone ?? undefined}
      actions={<Btn label="رجوع" kind="secondary" small onPress={() => router.push('/admin/customers' as any)} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Badge label={p.number_confirmed ? 'الرقم متأكد' : 'الرقم مش متأكد'} tone={p.number_confirmed ? 'ok' : 'warn'} />
      </View>
      <P muted>{p.phone ?? '—'} · {p.created_at?.slice(0, 10)}</P>

      {/* التأكيد بالغلط لازم يتشال بالزرار، مش بـ SQL: الفريق بيكلّم ناس
          كتير على التليفون، وغلطة في رقم واحد معناها عميل مش قادر يطلب. */}
      <Card>
        <H2>تأكيد الرقم</H2>
        <P muted>
          {p.number_confirmed
            ? 'الرقم متأكد. لو اتأكد بالغلط، شيل التأكيد ويرجع زي الأول.'
            : 'أكّد الرقم بعد ما تتكلم معاه أو تتأكد منه.'}
        </P>
        <Btn
          label={p.number_confirmed ? 'شيل التأكيد' : 'أكّد الرقم'}
          kind={p.number_confirmed ? 'danger' : 'primary'}
          busy={busy}
          onPress={async () => {
            setBusy(true);
            try { await opsConfirmNumber(String(id), !p.number_confirmed); await load(); }
            catch (e: any) { setError(readableDbError(e?.message ?? 'مش نفع')); }
            finally { setBusy(false); }
          }}
        />
      </Card>

      <Card>
        <H2>العناوين</H2>
        {(d?.addresses ?? []).length === 0 ? <P muted>مفيش عناوين محفوظة.</P> : null}
        {(d?.addresses ?? []).map((a: any) => (
          <Row key={a.id} label={a.label ?? 'عنوان'} value={a.address_text ?? '—'} />
        ))}
      </Card>

      <Card>
        <H2>أوردراته</H2>
        {(d?.orders ?? []).length === 0 ? <P muted>مفيش أوردرات.</P> : null}
        {(d?.orders ?? []).slice(0, 40).map((o: any) => (
          <Btn key={o.id} label={`${orderCode(o.code)} · ${status(o.status)} · ${egp(o.total_cents)}`} kind="ghost" onPress={() => router.push(`/admin/order/${o.id}` as any)} />
        ))}
      </Card>

      <Card>
        <H2>تقييماته</H2>
        {(d?.ratings ?? []).length === 0 ? <P muted>مفيش تقييمات.</P> : null}
        {(d?.ratings ?? []).map((r: any, i: number) => (
          <View key={i}>
            <Row label={`${r.stars} نجوم · ${r.rater_role ?? '—'}`} value={r.created_at?.slice(0, 10)} />
            {r.note ? <P muted>{r.note}</P> : null}
            <Divider />
          </View>
        ))}
      </Card>
    </AdminShell>
  );
}
