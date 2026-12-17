import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Btn, Card, H1, H2, ListRow, Note, P, Row, Screen } from '../../src/components/ui';
import { VersionFoot } from '../../src/components/VersionFoot';
import { LegalLinks } from '../../src/components/LegalLinks';
import { HelpLink } from '../../src/components/HelpLink';
import { BiometricSetting } from '../../src/components/BiometricSetting';
import { DeleteAccount } from '../../src/components/DeleteAccount';
import { RoleTabs } from '../../src/components/RoleTabs';
import { useAuth } from '../../src/lib/auth';
import { useI18n } from '../../src/lib/i18n';
import { myShopRole, myShops, type Shop, type ShopRole } from '../../src/lib/shops';
import { color, space, type as T } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';
import { RoleSwitcher } from '../../src/components/RoleSwitcher';
import { Icon } from '../../src/components/Icon';

/** بروفايل المحل: نفس آخر تبويب في كل دور، والمحتوى بيختلف. */
export default function ShopProfile() {
  const { signOut } = useAuth();
  const { t, text } = useI18n();
  const router = useRouter();
  const [shop, setShop] = useState<Shop | null>(null);
  const [role, setRole] = useState<ShopRole | null>(null);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const shops = await myShops();
        const mine = shops[0] ?? null;
        setShop(mine);
        if (mine) setRole(await myShopRole(mine.id));
      })();
    }, []),
  );

  return (
    <Screen footer={<RoleTabs role="shop" active="profile" />}>
      <H1 style={text}>حسابي</H1>
      <RoleSwitcher />
      {shop ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="store" size={26} color={color.primaryDark} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[T.h2, text]} numberOfLines={1}>{shop.name}</Text>
              <Text style={[T.small, text, { color: color.muted }]} numberOfLines={1}>{shop.address_text}</Text>
            </View>
          </View>
          <Note tone={shop.is_open ? 'ok' : 'warn'}>{shop.is_open ? 'المحل مفتوح وبيستقبل طلبات' : 'المحل مقفول'}</Note>
        </Card>
      ) : (
        <Note>مفيش محل على الحساب ده لسه.</Note>
      )}

      <Card>
        <H2 style={text}>بيانات المحل</H2>
        <Row label="رقم المحفظة" value={shop?.wallet_number ?? '—'} />
        <HelpLink slug="shop-no-wallet-number" text="معنديش رقم محفظة؟" />
        <Row label="وقت التحضير" value={`${shop?.prep_minutes ?? 0} دقيقة`} />
        <Btn label="عدّل صفحة المحل" kind="ghost" onPress={() => router.push('/setup' as never)} />
      </Card>

      {role === 'owner' ? (
        <Card>
          <H2 style={text}>المحل والشغل</H2>
          <ListRow
            icon="user"
            title="الناس اللي بتشتغل في المحل"
            subtitle="ضيف كاشير أو مدير بالرقم، وشيله في أي وقت"
            onPress={() => router.push('/staff' as never)}
          />
          <ListRow
            icon="clock"
            title="مواعيد الشغل"
            subtitle="امتى المحل يستقبل طلبات — و«مفتوح دلوقتي» بالسيرفر"
            onPress={() => router.push('/hours' as never)}
          />
        </Card>
      ) : null}

      {role === 'owner' || role === 'manager' ? (
        <Card>
          <H2 style={text}>روح اطلبلي</H2>
          <ListRow
            icon="basket"
            title="اطلب من التطبيق زي أي عميل"
            subtitle="فرع تاني أو حاجة من محل تاني. المحل بتاعك مش هيظهر لك."
            onPress={() => router.push('/customer' as never)}
          />
        </Card>
      ) : null}

      <Card>
        <ListRow icon="orders" title={t('orderBoard')} onPress={() => router.replace('/orders' as never)} />
        <ListRow icon="info" title={t('helpCenter')} onPress={() => router.push('/help' as never)} />
      </Card>

      <Card>
        <BiometricSetting />
        <DeleteAccount />
        <LegalLinks />
      </Card>

      <Btn label={t('signOut')} kind="secondary" onPress={() => signOut()} />
          <VersionFoot />
    </Screen>
  );
}
