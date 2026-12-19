import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Btn, Card, H1, H2, ListRow, Note, P, Row, Screen } from '../../src/components/ui';
import { LegalLinks } from '../../src/components/LegalLinks';
import { appRuntimeLabel, appVersionLabel } from '../../src/lib/appVersion';
import { BiometricSetting } from '../../src/components/BiometricSetting';
import { DeleteAccount } from '../../src/components/DeleteAccount';
import { RoleTabs } from '../../src/components/RoleTabs';
import { WalletCard } from '../../src/components/WalletCard';
import { useAuth } from '../../src/lib/auth';
import { myDebt, type CustomerDebt } from '../../src/lib/debt';
import { displayAccount } from '../../src/lib/phone';
import { useI18n } from '../../src/lib/i18n';
import { color, space, type as T } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';
import { useCallback, useEffect, useState } from 'react';
import { egp } from '../../src/lib/format';
import { RoleSwitcher } from '../../src/components/RoleSwitcher';

/** البروفايل: آخر تبويب في كل دور، ونفس المكان دايمًا. */
export default function CustomerProfile() {
  const { session, profile, signOut } = useAuth();
  const { t, text, ltr } = useI18n();
  const router = useRouter();

  // الدين اللي عليه: بيتقسم على أول أوردرين جايين، ومفيش منع للطلب.
  const [debt, setDebt] = useState<CustomerDebt | null>(null);
  const loadDebt = useCallback(async () => {
    setDebt(await myDebt().catch(() => null));
  }, []);
  useEffect(() => {
    if (session) loadDebt();
  }, [session, loadDebt]);

  const account = profile?.full_name?.trim() || displayAccount(session?.user.email) || '';
  const initial = account.trim().charAt(0) || 'د';

  return (
    <Screen footer={<RoleTabs role="customer" active="profile" />}>
      <H1 style={text}>{t('account')}</H1>
      <WalletCard />
      {debt && debt.remaining_cents > 0 ? (
        <Card>
          <H2 style={text}>عليك دين</H2>
          <Row label="الباقي" value={egp(debt.remaining_cents)} strong />
          {debt.debts.map((d) => (
            <Row
              key={d.id}
              label={`أوردر ${d.order_code ?? ''}`}
              value={`${egp(d.remaining_cents)} · باقي ${d.installments_left} أوردر`}
            />
          ))}
          <P muted style={text}>
            الدين بيتقسم على أوردرين جايين وبيتحصل كاش مع التوصيل. تقدر تطلب عادي، ومفيش أي مبلغ بيتخصم
            منك غير لما تستلم الأوردر.
          </P>
        </Card>
      ) : null}
      <RoleSwitcher />

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...T.h2, color: color.primaryDark }}>{initial}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[T.h2, text]} numberOfLines={1}>{account}</Text>
            <Text style={[T.small, ltr, { color: color.muted }]}>{displayAccount(session?.user.email)}</Text>
          </View>
        </View>
        {profile?.number_confirmed ? <Note tone="ok">رقمك متأكد ✓</Note> : null}
      </Card>

      <Card>
        <H2 style={text}>{t('myAddresses')}</H2>
        <P muted style={text}>عناوينك المحفوظة بتظهرلك في السلة وقت الطلب.</P>
        <Btn label="العناوين المحفوظة" kind="ghost" onPress={() => router.push('/addresses' as never)} />
      </Card>

      <Card>
        <ListRow icon="orders" title={t('quickOrders')} onPress={() => router.push('/my-orders' as never)} />
        <ListRow icon="info" title={t('helpCenter')} onPress={() => router.push('/help' as never)} />
        <ListRow icon="scooter" title={t('workWithUs')} tone="accent" onPress={() => router.push('/join-courier' as never)} />
      </Card>

      <Card>
        <BiometricSetting />
        <DeleteAccount />
        <LegalLinks />
      </Card>

      <Btn label={t('signOut')} kind="secondary" onPress={() => signOut()} />
      <Row label="النسخة" value={appVersionLabel()} />
      <Row label="نسخة التشغيل" value={appRuntimeLabel()} />
    </Screen>
  );
}
