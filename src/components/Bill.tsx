import { View } from 'react-native';

import { Badge, Card, Divider, H2, Note, P, Row } from './ui';
import { billChanges, type Bill } from '../lib/bill';
import { dayTime, egp } from '../lib/format';
import { useI18n } from '../lib/i18n';

/**
 * The order's bill. One component, one row of data, shown to the customer, the
 * courier and the shop: the same figures everywhere, and none of them can
 * change a number on it.
 */
export function BillCard({ bill }: { bill: Bill }) {
  const { t, text, row: dirRow } = useI18n();
  const current = bill.current;
  const changes = billChanges(bill);
  const cashShops = current.shops.filter((shop) => shop.payment_method === 'cash');
  const walletShops = current.shops.filter((shop) => shop.payment_method === 'wallet');

  const changeLine = (change: ReturnType<typeof billChanges>[number]) => {
    switch (change.kind) {
      case 'removed':
        return t('billChangeRemoved', { name: change.name ?? '', shop: change.shop_name ?? '' });
      case 'added':
        return t('billChangeAdded', { name: change.name ?? '', shop: change.shop_name ?? '', to: change.to ?? '' });
      case 'quantity':
        return t('billChangeQuantity', {
          name: change.name ?? '',
          shop: change.shop_name ?? '',
          from: change.from ?? '',
          to: change.to ?? '',
        });
      case 'price':
        return t('billChangePrice', {
          name: change.name ?? '',
          shop: change.shop_name ?? '',
          from: change.from ?? '',
          to: change.to ?? '',
        });
      case 'fee':
        return t('billChangeFee', { from: change.from ?? '', to: change.to ?? '' });
      default:
        return t('billChangeTotal', { from: change.from ?? '', to: change.to ?? '' });
    }
  };

  return (
    <Card>
      <View style={[dirRow, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <H2 style={text}>{t('billTitle', { code: bill.code })}</H2>
        <Badge label={t('billBadge')} />
      </View>
      <P muted style={text}>
        {t('billConfirmedAt', { when: dayTime(bill.confirmed_at) })}
      </P>

      {current.shops.map((shop) => (
        <View key={shop.shop_id} style={{ gap: 4 }}>
          <Divider />
          <H2 style={text}>{shop.shop_name}</H2>
          {current.lines
            .filter((line) => line.shop_id === shop.shop_id)
            .map((line) => (
              <View key={line.order_item_id} style={{ gap: 2 }}>
                <Row label={`${line.quantity} × ${line.name}`} value={egp(line.line_total_cents)} />
                <P muted style={text}>
                  {t('billUnitPrice', { amount: egp(line.unit_price_cents) })}
                </P>
              </View>
            ))}
          <Row label={t('billShopAmount')} value={egp(shop.subtotal_cents)} strong />
        </View>
      ))}

      <Divider />
      <Row label={t('itemsLabel')} value={egp(current.items_total_cents)} />
      <Row label={t('billDeliveryFee')} value={egp(current.delivery_fee_cents)} />
      <Row label={t('total')} value={egp(current.order_total_cents)} strong />
      <Row label={t('deliverTo')} value={bill.address} />

      <Divider />
      <H2 style={text}>{t('billCashTitle')}</H2>
      <Row label={t('billCashFromCustomer')} value={egp(current.cash_from_customer_cents)} strong />
      {cashShops.map((shop) => (
        <Row
          key={`cash-${shop.shop_id}`}
          label={t('billCashToShop', { shop: shop.shop_name })}
          value={egp(shop.subtotal_cents)}
        />
      ))}
      {walletShops.map((shop) => (
        <View key={`wallet-${shop.shop_id}`} style={{ gap: 2 }}>
          <Row
            label={t('billWalletToShop', { shop: shop.shop_name })}
            value={egp(shop.subtotal_cents)}
          />
          {shop.wallet_number ? (
            <P muted style={text}>
              {t('billWalletOn', { number: shop.wallet_number })}
            </P>
          ) : null}
        </View>
      ))}
      <Row label={t('billCourierEarning')} value={egp(current.delivery_fee_cents)} />

      {changes.length > 0 ? (
        <View style={{ gap: 4 }}>
          <Divider />
          <Note tone="warn">{t('billChangedTitle')}</Note>
          <P muted style={text}>
            {t('billChangedBody')}
          </P>
          {changes.map((change, index) => (
            <P key={`${change.kind}-${index}`} style={text}>
              {changeLine(change)}
            </P>
          ))}
        </View>
      ) : null}
    </Card>
  );
}
