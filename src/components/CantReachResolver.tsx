import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Btn, Note, P } from './ui';
import { Text } from './Text';
import { useI18n } from '../lib/i18n';
import { egp } from '../lib/format';
import { readableDbError } from '../lib/messages';
import { opsCantReachEvidence, opsOrderCash, opsResolveCantReach, opsResolveCustomerDebt, type OrderCash } from '../lib/ops';

/**
 * قرار الأوبس في «المندوب مش قادر يوصّل» (0321).
 *
 * الأرقام بتتعرض **قبل** الدوس، لأن ده أول مسار في التطبيق بيخسّر حد فلوس:
 *   المحل يرجّع للمندوب اللي دفعه · المندوب يرجّع للعميل · المندوب ياخد مشواره
 *   · المحل خسر الأكل · المنصة ولا جنيه.
 *
 * ورسوم التوصيل **مش بترجع** لما العميل ما يردش — المشوار اتعمل.
 */
export function CantReachResolver({
  orderId,
  onDone,
}: {
  orderId: string;
  onDone?: (decision: 'return_to_shop' | 'deliver_tomorrow') => void;
}) {
  const { t, text } = useI18n();
  const [cash, setCash] = useState<OrderCash | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // الشرطين الإجباريين على السيرفر: صورة الأكل وتأكيد المحل.
  const [evidence, setEvidence] = useState<{ photo: boolean; refused: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    opsOrderCash(orderId)
      .then((row) => {
        if (alive) setCash(row);
      })
      .catch((e: any) => {
        if (alive) setError(readableDbError(e?.message ?? 'مش قادر أقرا الفلوس'));
      });
    // الدالة دي كانت **مش بتتنفذ خالص**: الـreturn بتاع التنظيف كان مكتوب قبلها،
    // فأي سطر بعده في نفس الـeffect بيبقى كود ميت. النتيجة إن evidence فضل null
    // للأبد، وزرار «دين على العميل» قعد مقفول حتى والشرطين متحققين في الداتابيز.
    opsCantReachEvidence(orderId)
      .then((row) => {
        if (alive) setEvidence(row);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [orderId]);

  async function resolveDebt() {
    setBusy('debt');
    setError(null);
    try {
      await opsResolveCustomerDebt(orderId, 'دين على العميل — المندوب خد الأكل');
      onDone?.('return_to_shop');
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش نفع'));
    } finally {
      setBusy(null);
    }
  }

  async function resolve(decision: 'return_to_shop' | 'deliver_tomorrow') {
    setBusy(decision);
    setError(null);
    try {
      await opsResolveCantReach(orderId, decision, decision === 'return_to_shop' ? 'رجوع للمحل — العميل مش بيرد' : 'تسليم بكرة');
      onDone?.(decision);
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش نفع'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: 6 }}>
      {error ? <Note tone="danger">{error}</Note> : null}
      {cash ? (
        <P muted style={[text, { fontSize: 12 }]}>
          {`ترجيع للمحل — المحل يرجّع ${egp(cash.shop_return_cents)} للمندوب · المندوب يرجّع ${egp(cash.customer_refund_cents)} للعميل · المندوب ياخد مشواره · المحل خسر الأكل · المنصة ولا جنيه.`}
        </P>
      ) : (
        <P muted style={text}>بقرا الفلوس…</P>
      )}
      {evidence && (!evidence.photo || !evidence.refused) ? (
        <Note tone="warn">
          {`قرار الدين مقفول لحد ما الشرطين يتموا: ${
            !evidence.photo ? t('photoEvidenceMissing') : ''
          }${!evidence.photo && !evidence.refused ? ' و' : ''}${
            !evidence.refused ? 'تأكيد المحل إنه رفض يستلم' : ''
          }.`}
        </Note>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Btn
            small
            kind="danger"
            label="دين على العميل"
            busy={busy === 'debt'}
            disabled={!evidence || !evidence.photo || !evidence.refused}
            onPress={resolveDebt}
          />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Btn
            small
            kind="primary"
            label="ترجيع للمحل"
            busy={busy === 'return_to_shop'}
            onPress={() => resolve('return_to_shop')}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Btn
            small
            kind="secondary"
            label="تسليم بكرة"
            busy={busy === 'deliver_tomorrow'}
            onPress={() => resolve('deliver_tomorrow')}
          />
        </View>
      </View>
      <Text style={[text, { fontSize: 11, opacity: 0.7 }]}>
        رسوم التوصيل مش بترجع لما العميل ما يردش — المشوار اتعمل.
      </Text>
    </View>
  );
}
