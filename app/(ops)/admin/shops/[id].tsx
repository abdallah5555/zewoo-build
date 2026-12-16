import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { AdminShell } from '../../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../../src/lib/messages';
import { Badge, Btn, Card, Divider, H2, Loading, Note, P, Row } from '../../../../src/components/ui';
import { egp } from '../../../../src/lib/format';
import { opsShopDetail } from '../../../../src/lib/opsAdmin';
import { opsSetReview, opsSetShopOpen } from '../../../../src/lib/ops';
import { SHOP_REVIEW_REJECT_REASONS } from '../../../../src/lib/orders';
import { useI18n } from '../../../../src/lib/i18n';

const REVIEW: Record<string, string> = {
  approved: 'معتمد',
  pending: 'مستني المراجعة',
  rejected: 'مرفوض',
};

export default function AdminShopDetail() {
  const { status } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setD(await opsShopDetail(String(id)));
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل المحل'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try { await fn(); await load(); } catch (e: any) { setError(readableDbError(e?.message ?? 'مش نفع')); } finally { setBusy(null); }
  }

  if (loading) return <Loading label="بتحممّل" />;
  const s = d?.shop ?? {};

  return (
    <AdminShell
      title={s.name ?? 'محل'}
      subtitle={s.address_text ?? undefined}
      actions={<Btn label="رجوع" kind="secondary" small onPress={() => router.push('/admin/shops' as any)} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Badge label={s.is_open ? 'مفتوح' : 'مقفول'} tone={s.is_open ? 'ok' : 'danger'} />
      </View>
      <P muted>{s.address_text ?? '—'} · {s.phone ?? '—'}</P>

      <Card>
        <H2>الحالة</H2>
        <Row label="المراجعة" value={REVIEW[s.review_status] ?? '—'} />
        <Row label="محفظة التحويل" value={s.wallet_number ?? '—'} />
        <Btn label={s.is_open ? 'اقفل المحل' : 'افتح المحل'} kind="ghost" busy={busy === 'open'} onPress={() => run('open', () => opsSetShopOpen(String(id), !s.is_open))} />
        {s.review_status !== 'approved' ? (
          <Btn label="اعتمد المحل" busy={busy === 'approve'} onPress={() => run('approve', () => opsSetReview('shop', String(id), 'approved', null))} />
        ) : null}
        {/* الرفض لازم يقول لصاحب المحل السبب: من غير كده بيتوه ومش عارف يعمل إيه. */}
        {s.review_status !== 'rejected' ? (
          <>
            <P muted>سبب الرفض (صاحب المحل هو اللي هيقراه لوحده):</P>
            <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
              {SHOP_REVIEW_REJECT_REASONS.map((line) => (
                <Btn
                  key={line}
                  small
                  kind={rejectReason === line ? 'danger' : 'secondary'}
                  label={line}
                  onPress={() => setRejectReason(line)}
                />
              ))}
            </View>
            <Btn
              label="ارفض المحل"
              kind="danger"
              busy={busy === 'reject'}
              disabled={!rejectReason}
              onPress={() => run('reject', () => opsSetReview('shop', String(id), 'rejected', rejectReason))}
            />
          </>
        ) : null}
      </Card>

      <Card>
        <H2>الأعضاء</H2>
        {(d?.members ?? []).map((m: any) => (
          <Row key={m.profile_id} label={`${m.name ?? '—'}${m.is_owner ? ' · صاحب المحل' : ''}`} value={m.phone ?? '—'} />
        ))}
      </Card>

      <Card>
        <H2>المنيو</H2>
        {(d?.products ?? []).length === 0 ? <P muted>مفيش أصناف.</P> : null}
        {(d?.products ?? []).map((p: any) => (
          <Row key={p.id} label={`${p.name}${p.is_available ? '' : ' (مقفول)'}`} value={egp(p.price_cents)} />
        ))}
      </Card>

      <Card>
        <H2>الأوردرات</H2>
        {(d?.orders ?? []).length === 0 ? <P muted>مفيش أوردرات.</P> : null}
        {(d?.orders ?? []).slice(0, 30).map((o: any) => (
          <Btn key={o.order_id} label={`#${o.code} · ${status(o.status)} · ${egp(o.subtotal_cents)}`} kind="ghost" onPress={() => router.push(`/admin/order/${o.order_id}` as any)} />
        ))}
      </Card>

      <Card>
        <H2>التقييمات</H2>
        {(d?.ratings ?? []).length === 0 ? <P muted>مفيش تقييمات.</P> : null}
        {(d?.ratings ?? []).map((r: any, i: number) => (
          <View key={i}>
            <Row label={`${r.stars} نجوم · ${r.customer ?? '—'}`} value={r.created_at?.slice(0, 10)} />
            {r.note ? <P muted>{r.note}</P> : null}
            <Divider />
          </View>
        ))}
      </Card>
    </AdminShell>
  );
}
