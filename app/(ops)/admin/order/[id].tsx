import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { AdminShell } from '../../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../../src/lib/messages';
import { Badge, Btn, Card, Divider, Field, H1, H2, Loading, Note, P, Row, Toggle } from '../../../../src/components/ui';
import { orderCancelReason, CUSTOMER_CANCEL_REASONS, customerHeadline } from '../../../../src/lib/orders';
import { egp, ltrText, orderCode } from '../../../../src/lib/format';
import { opsOrderDetail } from '../../../../src/lib/opsAdmin';
import { EVENT, ORDER_STATUS, PAY_STATUS, SHOP_STATUS, label } from '../../../../src/lib/opsLabels';
import { opsCancel, opsForceCancel } from '../../../../src/lib/ops';

// الحالات بتتكتب عربي هنا زي باقي الشاشة، مش الكود اللي جوه الداتابيز.
const ORDER_LABEL: Record<string, string> = {
  placed: 'اتعمل',
  confirmed: 'اتأكد',
  ready: 'جاهز',
  assigned: 'مع مندوب',
  picking_up: 'بيستلم',
  delivering: 'في الطريق',
  delivered: 'اتسلّم',
  cancelled: 'اتلغى',
  failed: 'فشل',
};
const SHOP_LABEL: Record<string, string> = {
  pending: 'مستني رد المحل',
  accepted: 'اتقبل',
  preparing: 'بيتحضّر',
  ready: 'جاهز',
  rejected: 'اترفض',
  dropped: 'اتشال',
};
const METHOD_LABEL: Record<string, string> = { cash: 'كاش', wallet: 'محفظة', card: 'كارت' };
const PAY_LABEL: Record<string, string> = {
  unpaid: 'متسددش',
  cash_paid_to_shop: 'مدفوع للمحل كاش',
  cash_collected: 'اتحصّل من العميل',
  transfer_claimed: 'التحويل اتقال',
  transfer_confirmed: 'التحويل اتأكد',
  refunded: 'اترجّع',
};
const LEDGER_KIND: Record<string, string> = {
  courier_paid_shop: 'المندوب دفع للمحل',
  courier_collected_customer: 'المندوب حصّل من العميل',
  courier_collected_delivery: 'المندوب حصّل أجرة التوصيل',
  courier_delivery_earning: 'أجرة التوصيل للمندوب',
  courier_settled: 'تصفية مع المندوب',
};
const LEDGER_STATUS: Record<string, string> = { open: 'مفتوح', settled: 'اتقفل' };

// الحالة ممكن تكون حالة أوردر أو حالة محل أو حالة دفع، فبندوّر في التلاتة.
const stateLabel = (v: unknown) => {
  const k = String(v ?? '').toLowerCase();
  return ORDER_STATUS[k] ?? SHOP_STATUS[k] ?? PAY_STATUS[k] ?? '—';
};

// القيم بتيجي أحيانًا كابيتال من الداتابيز، فبنقارن بالحروف الصغيرة كمان.
const L = (m: Record<string, string>, v: unknown) => {
  if (!v) return '—';
  const k = String(v);
  return m[k] ?? m[k.toLowerCase()] ?? k;
};

export default function AdminOrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [forceReason, setForceReason] = useState('');
  const [payFee, setPayFee] = useState(true);
  // «المندوب رجّع الكاش»: اختياري. لو رجّع الفلوس، صف الكاش بيتقفل مع الإلغاء؛
  // ولو ما رجّعهاش، الصف بيفضل مفتوح على المندوب (الدين ما بيتمسحش بلغاء).
  const [cashReturned, setCashReturned] = useState(false);
  const [busy, setBusy] = useState(false);
  // أول دوسة بتغيّر الكلام وبتقول إن اللي جاي إلغاء فعلي. الزرار اللي شكله ما
  // اتحركش بيخلّي المشغّل يفتكر اللوحة بايظة ويسيبها.
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmForce, setConfirmForce] = useState(false);
  // نفس اللي العميل بيقراه: ملاحظة الإلغاء من سجل الأوردر، مش عمود
  // cancel_reason اللي بيفضل فاضي لما الإدارة هي اللي تلغي.
  const [cancelNote, setCancelNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const detail = await opsOrderDetail(String(id));
      setD(detail);
      setCancelNote(await orderCancelReason(String(id)).catch(() => null));
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل الأوردر'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) return <Loading label="بتحممّل" />;

  const o = d?.order ?? {};
  const shops: any[] = d?.shops ?? [];
  const anyPickedUp = shops.some((s: any) => s.picked_up_at);
  const live = ['placed', 'confirmed', 'ready', 'assigned', 'picking_up', 'delivering'].includes(o.status ?? '');
  const cashAlreadyTaken = shops.some((s: any) => s.payment_status === 'cash_collected');
  const cashOwedBack = shops
    .filter((s: any) => s.payment_method === 'cash' && s.payment_status === 'cash_paid_to_shop')
    .reduce((sum: number, s: any) => sum + (s.subtotal_cents ?? 0), 0);
  const walletRefund = shops
    .filter((s: any) => s.payment_method === 'wallet' && ['transfer_claimed', 'transfer_confirmed'].includes(s.payment_status))
    .reduce((sum: number, s: any) => sum + (s.subtotal_cents ?? 0), 0);
  return (
    <AdminShell
      title={`${orderCode(o.code)}`}
      subtitle={o.kind === 'parcel' ? 'طرد' : o.kind === 'buy_for_me' ? 'اشتريلي' : 'أوردر عادي'}
      actions={<Btn label="رجوع" kind="secondary" small onPress={() => router.push('/admin/orders' as any)} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <P muted>{o.created_at?.slice(0, 16).replace('T', ' ')}</P>
        <Badge label={L(ORDER_LABEL, o.status)} tone={o.status === 'delivered' ? 'ok' : o.needs_help ? 'danger' : 'warn'} />
      </View>

      {/* اللي العميل شايفه دلوقتي، جنب اسم الحالة الداخلي. لما عميل يتصل ويقول
          «التطبيق قالي المحل لسه بيأكد»، اللي بيرد لازم يشوف نفس الجملة بدل ما
          يستنتجها من كلمة الحالة. */}
      <Row
        label="اللي العميل شايفه"
        value={customerHeadline({
          status: o.status ?? '',
          hasCourier: Boolean(o.courier_id),
          pickedUp: anyPickedUp,
          stops: shops.map((s: any) => ({ status: s.status })),
        })}
      />

      {/* أوردر مات لازم يقول ليه على نفسه، مش على سطر المحل بس. السبب بييجي
          من orders.cancel_reason بعد ما بقى موجود (هجرة 0133). */}
      {['cancelled', 'failed'].includes(o.status ?? '') ? (
        <Note tone="danger">
          {[
            L(ORDER_LABEL, o.status),
            (o as any).cancelled_at ? String((o as any).cancelled_at).slice(0, 16).replace('T', ' ') : null,
            cancelNote ? `السبب: ${cancelNote}` : 'مفيش سبب متسجل',
          ]
            .filter(Boolean)
            .join(' · ')}
        </Note>
      ) : null}

      <Card>
        <H2>الأطراف</H2>
        <Row label="العميل" value={`${d?.customer?.full_name ?? '—'} · ${d?.customer?.phone ? ltrText(d.customer.phone) : '—'}`} />
        <Row label="المندوب" value={d?.courier ? `${d.courier.full_name ?? '—'} · ${d.courier.phone ? ltrText(d.courier.phone) : '—'}` : 'لسه مفيش'} />
        <Row label="التوصيل إلى" value={o.delivery_address_text ?? '—'} />
        {o.delivery_notes ? <Row label="ملاحظات" value={o.delivery_notes} /> : null}
        {o.kind === 'parcel' ? <Row label="وصف الطرد" value={o.parcel_description ?? '—'} /> : null}
      </Card>

      <Card>
        <H2>الحاجات</H2>
        {(d?.items ?? []).length === 0 ? <P muted>مفيش بنود.</P> : null}
        {(d?.items ?? []).map((i: any) => (
          <Row key={i.id} label={`${i.quantity} × ${i.name}`} value={egp(i.line_total_cents)} />
        ))}
        <Divider />
        <Row label="الحاجات" value={egp(o.basket_total_cents ?? 0)} />
        <Row label="رسوم التوصيل" value={egp(o.delivery_fee_cents ?? 0)} />
        <Row label="الإجمالي" value={egp(o.total_cents ?? 0)} strong />
      </Card>

      <Card>
        <H2>المحلات والاستلام</H2>
        {(d?.shops ?? []).map((s: any) => (
          <View key={s.id}>
            <Row label={`${s.position}. ${s.name ?? '—'}`} value={L(SHOP_LABEL, s.status)} />
            <Row
              label="الدفع"
              value={`${L(METHOD_LABEL, s.payment_method)} · ${L(PAY_LABEL, s.payment_status)} · ${egp(s.subtotal_cents ?? 0)}`}
            />
            {s.picked_up_at ? <Row label="اتاخد" value={s.picked_up_at.slice(0, 16).replace('T', ' ')} /> : null}
            <Divider />
          </View>
        ))}
      </Card>

      <Card>
        <H2>الفلوس</H2>
        {(d?.ledger ?? []).length === 0 ? <P muted>مفيش حركة في الخزنة.</P> : null}
        {(d?.ledger ?? []).map((l: any) => (
          <Row key={l.id} label={`${L(LEDGER_KIND, l.kind)} · ${L(LEDGER_STATUS, l.status)}`} value={egp(l.amount_cents)} />
        ))}
        {(d?.payments ?? []).length > 0 ? <Divider /> : null}
        {(d?.payments ?? []).map((p: any) => (
          <Row key={p.id} label={`دفع · ${L(METHOD_LABEL, p.method)} · ${L(PAY_LABEL, p.status)}`} value={egp(p.amount_cents)} />
        ))}
      </Card>

      <Card>
        <H2>المحادثة</H2>
        {(d?.chat ?? []).length === 0 ? <P muted>مفيش رسايل.</P> : null}
        {(d?.chat ?? []).map((m: any) => (
          <View key={m.id}>
            <P muted>{m.author_name ?? m.author_role ?? '—'} · {m.created_at?.slice(11, 16)}</P>
            {m.body ? <P>{m.body}</P> : null}
            {m.image_path ? <P muted>صورة</P> : null}
          </View>
        ))}
      </Card>

      {['placed', 'confirmed', 'ready', 'assigned'].includes(o.status ?? '') && !anyPickedUp ? (
        <Card>
          <H2>إلغاء الأوردر</H2>
          <ReasonPicker value={reason} onChange={setReason} />
          <Btn
            label={
              reason.trim().length === 0
                ? 'اختار سبب الأول'
                : confirmCancel
                  ? `متأكد؟ ألغِ الأوردر ${orderCode(o.code)}`
                  : `ألغِ الأوردر ${orderCode(o.code)}`
            }
            kind={confirmCancel ? 'danger' : 'primary'}
            busy={busy}
            disabled={reason.trim().length === 0}
            onPress={async () => {
              if (!confirmCancel) { setConfirmCancel(true); return; }
              setConfirmCancel(false);
              setBusy(true);
              try { await opsCancel(String(id), reason.trim()); setReason(''); await load(); }
              catch (e: any) { setError(readableDbError(e?.message ?? 'مش نفع')); }
              finally { setBusy(false); }
            }}
          />
        </Card>
      ) : null}

      {anyPickedUp && live ? (
        <Card>
          <H2>إلغاء بعد الاستلام (استثناء)</H2>
          {cashAlreadyTaken ? (
            <Note tone="danger">
              المندوب قبض كاش من العميل، فده مش إلغاء. اقفل الأوردر «اتسلّم» أو «فشل» من الشاشة بدل الإلغاء.
            </Note>
          ) : (
            <>
              <P muted>
                الإلغاء العادي مقفول بعد الاستلام. الاستثناء ده بيوقف الأوردر ويحلّ الفلوس كده:
              </P>
              <Row label="رسوم التوصيل للمندوب" value={payFee ? `${egp(o.delivery_fee_cents ?? 0)} من النظام` : 'مش هتتدفع'} />
              {cashOwedBack > 0 ? (
                <Row label="كاش دفعته للمحلات" value={`${egp(cashOwedBack)} بترجعله من شاشة الفلوس`} />
              ) : null}
              {cashOwedBack > 0 ? (
                <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}>
                  <P muted>المندوب رجّع الكاش</P>
                  <Toggle value={cashReturned} onChange={setCashReturned} />
                </View>
              ) : null}
              {cashOwedBack > 0 ? (
                <Note>
                  {cashReturned
                    ? 'الصف هيتقفل مع الإلغاء لأنه رجّع الفلوس.'
                    : 'الصف هيفضل مفتوح على المندوب لحد ما حد يسوّيه بإيده — الإلغاء ما بيمسحش دين.'}
                </Note>
              ) : null}
              {walletRefund > 0 ? (
                <Row label="تحويل العميل للمحل" value={`${egp(walletRefund)} تترجّع للعميل`} />
              ) : null}
              {cashOwedBack === 0 && walletRefund === 0 ? <Row label="فلوس المحلات" value="مفيش حاجة اتدفعت" /> : null}
              <Divider />
              <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}>
                <P muted>ادفع للمندوب رسوم التوصيل</P>
                <Toggle value={payFee} onChange={setPayFee} />
              </View>
              <ReasonPicker value={forceReason} onChange={setForceReason} />
              <Btn
                label={
                  forceReason.trim().length === 0
                    ? 'اختار سبب الأول'
                    : confirmForce
                      ? 'متأكد؟ ألغِ الأوردر بعد الاستلام'
                      : 'ألغِ الأوردر بعد الاستلام'
                }
                kind="danger"
                busy={busy}
                disabled={forceReason.trim().length === 0}
                onPress={async () => {
                  if (!confirmForce) { setConfirmForce(true); return; }
                  setConfirmForce(false);
                  setBusy(true);
                  setError(null);
                  try {
                    await opsForceCancel(String(id), forceReason.trim(), payFee, cashReturned);
                    setForceReason('');
                    setCashReturned(false);
                    await load();
                  } catch (e: any) {
                    setError(readableDbError(e?.message ?? 'مش نفع'));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </>
          )}
        </Card>
      ) : null}

      <Card>
        <H2>الخط الزمني</H2>
        {(d?.timeline ?? []).map((e: any) => (
          <Row
            key={e.id}
            label={`${label(EVENT, e.event, 'حركة على الأوردر')}${e.from_state && e.to_state ? ` (${stateLabel(e.from_state)} → ${stateLabel(e.to_state)})` : ''}`}
            value={`${e.actor_name ?? e.actor_role ?? '—'} · ${e.created_at?.slice(0, 16).replace('T', ' ')}`}
          />
        ))}
      </Card>
    </AdminShell>
  );
}

/**
 * سبب الإلغاء اللي العميل هيقراه: قايمة مقفولة، مش كلام حر. الخانة الحرة كانت
 * بتطبع «اختبار من الإدارة» على شاشة العميل، وأي حد بيكتب ملاحظة داخلية كان
 * بيوصلها له. اللي مش في القايمة ما بيعديش.
 */
function ReasonPicker({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <P muted>السبب اللي العميل هيقراه على شاشته (مش ملاحظة داخلية):</P>
      <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
        {CUSTOMER_CANCEL_REASONS.map((line) => (
          <Btn
            key={line}
            small
            kind={value === line ? 'primary' : 'secondary'}
            label={line}
            onPress={() => onChange(line)}
          />
        ))}
      </View>
    </View>
  );
}
