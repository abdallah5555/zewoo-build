import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Card, H2, Note, P, Row } from './ui';
import { Text } from './Text';
import { useI18n } from '../lib/i18n';
import { egp } from '../lib/format';
import { color } from '../design/tokens';
import { myWallet, walletKindLabel, type MyWallet } from '../lib/wallet';

/**
 * بطاقة المحفظة — واحدة للثلاثة (مندوب · عميل · محل)، قراية بس.
 *
 * مقفولة ورا `active` (wallet_is_open على السيرفر): قبل ١ مارس مفيش أرصدة
 * بتتحرك، فالبطاقة بتقول «بتفتح …» وبتقف. مفيش أي زرار تحويل أو سحب هنا.
 */
export function WalletCard() {
  const { text } = useI18n();
  const [wallet, setWallet] = useState<MyWallet | null>(null);

  useEffect(() => {
    let alive = true;
    myWallet()
      .then((next) => {
        if (alive) setWallet(next);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!wallet || !wallet.wallet) return null;

  const startsOn = wallet.starts_on ? new Date(wallet.starts_on) : null;
  const startsLabel = startsOn
    ? startsOn.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' })
    : null;

  if (!wallet.active) {
    return (
      <Card>
        <H2 style={text}>محفظتك</H2>
        <Note>
          {startsLabel
            ? `المحفظة بتفتح ${startsLabel}. لحد ساعتها كل فلوسك بتتحسب في الأوردر نفسه، ومفيش رصيد بيتحرك هنا.`
            : 'المحفظة لسه مقفولة. لحد ما تفتح، كل فلوسك بتتحسب في الأوردر نفسه.'}
        </Note>
      </Card>
    );
  }

  const entries = wallet.entries.slice(0, 5);

  return (
    <Card>
      <H2 style={text}>محفظتك</H2>
      <Row label="الرصيد" value={egp(wallet.balance_cents)} strong />
      {entries.length === 0 ? (
        <P muted style={text}>مفيش حركة في المحفظة لسه.</P>
      ) : (
        entries.map((entry) => (
          <View key={entry.id} style={{ gap: 2, paddingVertical: 4 }}>
            <Row
              label={`${walletKindLabel(entry.kind)}${entry.order_code ? ` · #${entry.order_code}` : ''}`}
              value={`${entry.direction < 0 ? '−' : '+'}${egp(entry.amount_cents)}`}
            />
            <Text style={{ fontSize: 11.5, color: color.faint }}>
              {new Date(entry.created_at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}
            </Text>
          </View>
        ))
      )}
    </Card>
  );
}
