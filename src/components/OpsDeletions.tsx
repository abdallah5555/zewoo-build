import { useState } from 'react';
import { View } from 'react-native';

import { Badge, Btn, Card, Divider, H2, Note, P } from './ui';
import { ConfirmAction } from './ConfirmAction';
import { useI18n } from '../lib/i18n';
import { egp } from '../lib/format';
import { opsCompleteAccountDeletion, opsDeletionStoragePaths, type OpsDeletion } from '../lib/account';
import { supabase } from '../lib/supabase';

/** طلبات حذف الحساب اللي وصلت من الناس، بالإدارة تتصرف فيها. */
export function OpsDeletions({ items, onChanged }: { items: OpsDeletion[]; onChanged: () => void }) {
  const { t, text, row } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  /**
   * أسباب الحذف من قايمة مقفولة: الحذف بيتم مرة واحدة ومفيش رجوع، فلازم يبقى
   * في السجل سبب يفهمه أي حد بعد كده. الكلام الحر مش مسموح هنا.
   */
  const REASONS = [
    'صاحب الحساب طلب الحذف من التطبيق.',
    'الحساب مكرر ومش مستخدم.',
    'الحساب مخالف لشروط الاستخدام.',
    'طلب الحذف على واتساب أو من الدعم.',
  ];

  async function complete(id: string, note: string) {
    setBusy(id);
    setError(null);
    setDone(null);
    try {
      // الملفات بتتشال من التخزين الأول (Storage API)، والدالة بتتأكد بعدها إنها خلصت.
      const paths = await opsDeletionStoragePaths(id);
      if (paths.length) {
        const { error: storageError } = await supabase.storage.from('documents').remove(paths);
        if (storageError) throw new Error(storageError.message);
      }
      await opsCompleteAccountDeletion(id, note);
      setDone(t('opsDeletionDone'));
      onChanged();
    } catch (caught) {
      const message = (caught as Error).message;
      setError(
        /LIVE_ORDER|OPEN_CASH|SHOP_HAS_LIVE_ORDERS/.test(message)
          ? t('opsDeletionBlocked')
          : /DOCUMENTS_STILL_THERE/.test(message)
            ? t('opsDeletionDocsRemain')
            : message,
      );
    } finally {
      setBusy(null);
    }
  }

  if (!items.length) {
    return <P muted style={text}>{t('opsDeletionsEmpty')}</P>;
  }

  return (
    <View style={{ gap: 12 }}>
      {items.map((item) => {
        const b = item.blockers ?? { live_orders: 0, shop_live_orders: 0, open_cash_cents: 0, documents_in_review: 0 };
        const roleLabel = item.role === 'shop' ? t('roleShop') : item.role === 'courier' ? t('roleCourier') : t('roleCustomer');
        const blocked = (b.live_orders ?? 0) > 0 || (b.shop_live_orders ?? 0) > 0 || (b.open_cash_cents ?? 0) > 0;
        return (
          <Card key={item.id}>
            <View style={[row, { justifyContent: 'space-between', alignItems: 'center' }]}>
              <H2 style={text}>{item.name ?? item.phone ?? item.role}</H2>
              <Badge label={roleLabel} tone="chip" />
            </View>
            <P muted style={text}>
              {item.phone ?? '—'} · {`\u2066${item.created_at.slice(0, 10)}\u2069`}
            </P>
            {item.note ? <P style={text}>{item.note}</P> : null}
            {item.acknowledged ? <P muted style={text}>{t('opsDeletionAck')}</P> : null}
            <Divider />
            {(b.live_orders ?? 0) > 0 ? <P style={text}>• {t('opsDeletionLiveOrders', { n: String(b.live_orders) })}</P> : null}
            {(b.shop_live_orders ?? 0) > 0 ? <P style={text}>• {t('opsDeletionShopOrders', { n: String(b.shop_live_orders) })}</P> : null}
            {(b.open_cash_cents ?? 0) > 0 ? <P style={text}>• {t('opsDeletionOpenCash', { amount: egp(b.open_cash_cents) })}</P> : null}
            {(b.documents_in_review ?? 0) > 0 ? <P style={text}>• {t('opsDeletionDocs', { n: String(b.documents_in_review) })}</P> : null}
            {/* حذف حساب شخص: الشيت بيسممّي الشخص ويطلب سبب من قايمة، والزرار
                اللي بينفّذ حاجة تانية خالص غير الزرار اللي فتح الشيت. */}
            <ConfirmAction
              trigger={t('opsDeletionComplete')}
              title={`هتحذف حساب ${item.name ?? item.phone ?? '—'} نهائي؟`}
              lines={[
                { label: 'الاسم', value: item.name ?? '—' },
                { label: 'الرقم', value: item.phone ?? '—', ltr: true },
                { label: 'السبب', value: reason || 'لسه ما اتحددش' },
              ]}
              warning={
                blocked
                  ? 'الحساب عليه حاجات مفتوحة (أوردر أو فلوس)، فالحذف هيترفض لحد ما تتقفل.'
                  : 'بعد الحذف بيانات الشخص بتتشال واسمه بيبقى «حساب محذوف»، ومفيش رجوع.'
              }
              confirmLabel="احذف الحساب"
              kind="danger"
              disabled={blocked || reason.trim().length === 0}
              busy={busy === item.id}
              onConfirm={async () => {
                await complete(item.id, reason.trim());
                setReason('');
              }}
            />
            {!blocked ? (
              <View style={{ gap: 6 }}>
                <P muted style={text}>سبب الحذف (لازم تختار واحد)</P>
                {REASONS.map((line) => (
                  <Btn
                    key={line}
                    small
                    kind={reason === line ? 'primary' : 'secondary'}
                    label={line}
                    onPress={() => setReason(line)}
                  />
                ))}
              </View>
            ) : null}
          </Card>
        );
      })}
      {done ? <Note tone="ok">{done}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
    </View>
  );
}
