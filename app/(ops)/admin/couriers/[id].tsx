import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { AdminShell } from '../../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../../src/lib/messages';
import { Badge, Btn, Card, Divider, H2, Loading, Note, P, Row } from '../../../../src/components/ui';
import { egp, ltrText, orderCode } from '../../../../src/lib/format';
import { opsCourierDetail, opsStopCourier } from '../../../../src/lib/opsAdmin';
import { courierOpenCash, opsConfirmNumber, opsSettle } from '../../../../src/lib/ops';
import { LEDGER_KIND, ORDER_STATUS, PAY_STATUS, REVIEW, VEHICLE, label } from '../../../../src/lib/opsLabels';

export default function AdminCourierDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [cash, setCash] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setD(await opsCourierDetail(String(id)));
      // نفس التعبير اللي شاشة المندوب بتقرأ منه، مش حساب تاني في الشاشة.
      setCash(await courierOpenCash(String(id)).catch(() => 0));
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل المندوب'));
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
  const k = d?.courier ?? {};
  const p = d?.profile ?? {};
  const open = (d?.ledger ?? []).filter((l: any) => l.status === 'open');
  const earning = open.filter((l: any) => l.kind === 'courier_delivery_earning').reduce((s: number, l: any) => s + l.amount_cents, 0);
  // عمود حقيقي من 0154، مش قراءة في نص الملاحظة.
  const owed = open
    .filter((l: any) => l.kind === 'courier_paid_shop' && l.platform_borne === true)
    .reduce((s: number, l: any) => s + l.amount_cents, 0);

  return (
    <AdminShell
      title={p.full_name ?? 'مندوب'}
      subtitle={p.phone ? ltrText(p.phone) : undefined}
      actions={<Btn label="رجوع" kind="secondary" small onPress={() => router.push('/admin/couriers' as any)} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Badge label={k.is_suspended ? 'موقوف إداري' : k.is_available ? 'متاح' : 'أوفلاين'} tone={k.is_suspended ? 'danger' : k.is_available ? 'ok' : 'warn'} />
      </View>
      <P muted>{p.phone ? ltrText(p.phone) : '—'} · {label(VEHICLE, k.vehicle_type, '—')} {k.vehicle_model ?? ''}</P>

      {/* كارت المندوب بيفضل موجود بعد الموافقة، فالتأكيد لازم يبقى هنا كمان:
          مندوب مستنداته كاملة وواخد موافقة كان بيقف على شاشة المستندات للأبد
          لأن رقمه مش متأكد، ومكانش فيه مكان حد يدوس فيه. */}
      <Card>
        <H2>تأكيد الرقم</H2>
        <Badge label={p.number_confirmed ? 'الرقم متأكد' : 'الرقم مش متأكد'} tone={p.number_confirmed ? 'ok' : 'warn'} />
        <P muted>
          {p.number_confirmed
            ? 'الرقم متأكد. شيله لو اتأكد بالغلط — المندوب بيرجع زي الأول.'
            : 'المندوب ما يقدرش يستلم شغل قبل تأكيد الرقم. أكّده بعد ما تتكلم معاه.'}
        </P>
        <Btn
          label={p.number_confirmed ? 'شيل التأكيد' : 'أكد الرقم'}
          kind={p.number_confirmed ? 'danger' : 'primary'}
          busy={busy === 'number'}
          onPress={() => run('number', () => opsConfirmNumber(String(id), !p.number_confirmed))}
        />
      </Card>

      <Card>
        <H2>الفلوس</H2>
        {/* الرقم من غير إشارة، والجملة بتقول الفلوس رايحة في أي اتجاه. المشغّل
            مش لازم يفسّر سالب: موجب يعني المنصة عليها له، سالب يعني معاه كاش للمنصة. */}
        <Row
          label={cash > 0 ? 'المنصة عليها له' : cash < 0 ? 'معاه كاش للمنصة' : 'حسابه مظبوط'}
          value={egp(Math.abs(cash))}
          strong
        />
        <P muted>
          {cash > 0
            ? `التسوية بتدفعله ${egp(cash)}، لأنه دفع للمحلات أكتر من اللي حصّله.`
            : cash < 0
              ? `التسوية بتاخد منه ${egp(-cash)}، لأنه معاه كاش للمنصة.`
              : 'مفيش فلوس بينه وبين المنصة.'}
        </P>
        {owed > 0 ? (
          // فلوس دفعها للمحل في أوردر اتلغى بعد ما استلمه. المنصة بتحممّلها،
          // وبتتسجل له لحد ما التسوية تدفعها. مش داخلة في رصيد الكاش فوق.
          <Row label="مستحق له من المنصة (أوردر اتلغى بعد ما دفع للمحل)" value={egp(owed)} />
        ) : null}
        <Row label="أرباح مفتوحة" value={egp(earning)} />
        <Btn label="سوّي الكاش" busy={busy === 'settle'} onPress={() => run('settle', () => opsSettle(String(id)))} />
      </Card>

      <Card>
        <H2>الحالة</H2>
        <Row label="المراجعة" value={label(REVIEW, k.review_status)} />
        <Row label="التقييم" value={k.rating_count ? `${k.rating_avg} · ${k.rating_count}` : 'مفيش'} />
        <Row label="السعة" value={String(k.capacity_stops ?? 0)} />
        {k.is_suspended ? <P muted>{'موقوف إداريًا' + (k.suspended_reason ? ': ' + k.suspended_reason : '')}</P> : null}
        <Btn
          label={k.is_suspended ? 'رجّعه شغال' : 'وقّفه'}
          kind={k.is_suspended ? 'primary' : 'ghost'}
          busy={busy === 'stop'}
          onPress={() => run('stop', () => opsStopCourier(String(id), !k.is_suspended, k.is_suspended ? null : 'وقف من الإدارة'))}
        />
      </Card>

      <Card>
        <H2>أوردراته</H2>
        {(d?.orders ?? []).length === 0 ? <P muted>مفيش أوردرات.</P> : null}
        {(d?.orders ?? []).slice(0, 30).map((o: any) => (
          <Btn key={o.id} label={`${orderCode(o.code)} · ${label(ORDER_STATUS, o.status)} · ${egp(o.total_cents)}`} kind="ghost" onPress={() => router.push(`/admin/order/${o.id}` as any)} />
        ))}
      </Card>

      <Card>
        <H2>حركة الخزنة</H2>
        {(d?.ledger ?? []).length === 0 ? <P muted>مفيش حركة.</P> : null}
        {(d?.ledger ?? []).slice(0, 40).map((l: any) => (
          <Row key={l.id} label={`${label(LEDGER_KIND, l.kind, 'حركة خزنة')} · ${label(PAY_STATUS, l.status)}`} value={egp(l.amount_cents)} />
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
