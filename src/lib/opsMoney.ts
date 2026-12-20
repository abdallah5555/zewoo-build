import type { OpenLedgerRow } from './ops';

/**
 * تجميع الكاش المفتوح لكل أوردر — **دالة خالصة**، مفيش داتابيز ولا وقت ولا حالة.
 *
 * ليه هنا مش في الشاشة: الأرقام دي فلوس. الشاشة كانت بتجمعها في `ops.tsx`،
 * ومكانها الطبيعي موديول بيتختبر لوحده بأرقام ثابتة (شوف
 * `scripts/tests/money-cases.mjs`) من غير ما حد يفتح اللوحة.
 *
 * المعنى: «كاش في إيد المندوب» = اللي قبضه من العميل أو من رسوم التوصيل ولسه
 * ما اتسوّاش. «دفع للمحل» = فلوس خرجت من جيبه ولسه مستحق له. «مستحق له» =
 * أجر توصيل لسه ما اتقبضش.
 */
export type OrderCash = { collected: number; paidShop: number; owed: number };

export function openCashByOrder(rows: OpenLedgerRow[]): Record<string, OrderCash> {
  const map: Record<string, OrderCash> = {};
  for (const row of rows) {
    if (!row.order_id) continue;
    const slot = (map[row.order_id] ??= { collected: 0, paidShop: 0, owed: 0 });
    if (row.kind === 'courier_collected_customer' || row.kind === 'courier_collected_delivery') {
      slot.collected += row.amount_cents;
    } else if (row.kind === 'courier_paid_shop') {
      slot.paidShop += row.amount_cents;
    } else if (row.kind === 'courier_delivery_earning') {
      slot.owed += row.amount_cents;
    }
  }
  return map;
}
