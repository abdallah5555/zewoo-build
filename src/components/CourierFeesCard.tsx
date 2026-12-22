import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Card, H2, Note, Row } from './ui';
import { Text } from './Text';
import { useI18n } from '../lib/i18n';
import { egp } from '../lib/format';
import { color } from '../design/tokens';
import { courierFeeState, type CourierFeeState } from '../lib/courierFees';

/**
 * مصاريف الخدمة عند المندوب: المستحق، المدفوع، والهدايا اللي بتغطيها.
 *
 * القاعدة (قرار عبدالله): نسبة ٥٪ من أجرة كل مشوار، والرصيد يقدر ينزل لحد
 * −١٠٠ جنيه، وبعدها بيتوقف عن استقبال طلبات لحد ما يدفع ٥٠ على الأقل.
 * الأرقام جاية من السيرفر؛ الشاشة بتشرح بس ومش بتحسب.
 *
 * قبل ١ مارس (wallet_is_open = false) البطاقة مش بتظهر خالص — WalletCard
 * هي اللي بتقول «بتفتح …»، ومفيش داعي لسطرين عن نفس الحاجة.
 */
export function CourierFeesCard() {
  const { text } = useI18n();
  const [state, setState] = useState<CourierFeeState | null>(null);

  useEffect(() => {
    let alive = true;
    courierFeeState()
      .then((next) => {
        if (alive) setState(next);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!state || !state.active) return null;

  const due = state.remaining_due_cents;
  const blocked = state.fee_blocked;

  return (
    <Card>
      <H2 style={text}>مصاريف الخدمة</H2>
      <Row label="اتحسب عليك" value={egp(state.fees_accrued_cents)} />
      <Row label="دفعت" value={egp(state.fees_paid_cents)} />
      {state.credit_total_cents > 0 ? (
        <Row label="هدايا ورصيد بيغطي" value={egp(state.credit_total_cents)} />
      ) : null}
      <Row label="الباقي عليك" value={egp(due)} strong />
      {blocked ? (
        <Note tone="danger">
          {`مستحقك وصل ${egp(state.stop_cents)} فاستقبال الطلبات واقف. ادفع ${egp(
            state.resume_cents,
          )} على الأقل من الإدارة وترجع تستقبل على طول.`}
        </Note>
      ) : due > 0 ? (
        <Note>
          {`لما المستحق يوصل ${egp(state.stop_cents)} بيتوقف استقبال الطلبات. الهدايا بتتخصم من المستحق لوحدها.`}
        </Note>
      ) : (
        <View style={{ paddingTop: 2 }}>
          <Text style={[{ fontSize: 12.5, color: color.faint }, text]}>مفيش حاجة عليك.</Text>
        </View>
      )}
    </Card>
  );
}
