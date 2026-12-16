import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';

import { Icon } from './Icon';
import { Text } from './Text';
import { Tap } from './ui';
import { useAuth } from '../lib/auth';
import { myShopsList, type MyShopEntry } from '../lib/shops';
import { color, space } from '../design/tokens';

/**
 * شريط الجانب: الحساب اللي هو عميل وموظف محل في نفس الوقت لازم يعرف هو في أنهي عالم.
 * بيظهر فوق في الجانبين، وفيه زرار يوديه الجانب التاني على طول.
 */
export function SideBar() {
  const { profile } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [myShop, setMyShop] = useState<MyShopEntry | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const shops = await myShopsList();
      if (alive) setMyShop(shops[0] ?? null);
    })();
    return () => {
      alive = false;
    };
  }, [pathname]);

  if (!myShop) return null;

  const inShopSide = pathname?.startsWith('/orders') ||
    pathname?.startsWith('/catalogue') ||
    pathname?.startsWith('/inventory') ||
    pathname?.startsWith('/money') ||
    pathname?.startsWith('/staff') ||
    pathname?.startsWith('/setup');
  const isCustomerRole = profile?.role === 'customer';
  const isShopRole = profile?.role === 'shop';

  // الشريط للحساب اللي ليه جانبين فعلاً وبس: عميل شغال في محل، أو محل مفعّل له also_customer.
  const dual = (isCustomerRole && Boolean(myShop)) || (isShopRole && profile?.also_customer === true);
  if (!dual) return null;

  const label = inShopSide ? `انت في جانب المحل · ${myShop.name}` : 'انت في جانب العميل';
  const action = inShopSide ? 'ارجع لجانب العميل' : 'ادخل جانب المحل';
  const target = inShopSide ? '/customer' : '/orders';

  return (
    <Tap onPress={() => router.replace(target as never)} accessibilityLabel={action}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: 12,
          backgroundColor: inShopSide ? color.primarySoft : color.successSoft,
        }}>
        <Icon name={inShopSide ? 'store' : 'user'} size={15} color={inShopSide ? color.primaryDark : color.success} />
        <Text style={{ flex: 1, fontSize: 12, fontWeight: '800', color: inShopSide ? color.primaryDark : color.success }} numberOfLines={1}>
          {label}
        </Text>
        <Text style={{ fontSize: 11.5, fontWeight: '700', color: inShopSide ? color.primaryDark : color.success }}>{action}</Text>
      </View>
    </Tap>
  );
}
