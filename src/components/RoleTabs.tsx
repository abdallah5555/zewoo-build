import { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { myShopPermissions, myShops, type MyShopPermissions } from '../lib/shops';

import { Icon } from './Icon';
import { Text } from './Text';
import { color, space, type as T } from '../design/tokens';
import { Tap } from './ui';

export type RoleTabKey =
  | 'home'
  | 'offers'
  | 'basket'
  | 'orders'
  | 'profile'
  | 'products'
  | 'stock'
  | 'money'
  | 'earnings';

type Tab = { key: RoleTabKey; label: string; icon: 'home' | 'megaphone' | 'basket' | 'orders' | 'user' | 'grid' | 'chart' | 'money'; href: string };

const CUSTOMER: Tab[] = [
  { key: 'home', label: 'الرئيسية', icon: 'home', href: '/customer' },
  { key: 'offers', label: 'عروض', icon: 'megaphone', href: '/offers' },
  { key: 'basket', label: 'السلة', icon: 'basket', href: '/basket' },
  { key: 'orders', label: 'طلباتي', icon: 'orders', href: '/my-orders' },
  { key: 'profile', label: 'حسابي', icon: 'user', href: '/profile' },
];

const SHOP: Tab[] = [
  { key: 'orders', label: 'الطلبات', icon: 'orders', href: '/orders' },
  { key: 'products', label: 'المنتجات', icon: 'grid', href: '/catalogue' },
  { key: 'stock', label: 'المخزن', icon: 'chart', href: '/inventory' },
  { key: 'money', label: 'الفلوس', icon: 'money', href: '/money' },
  { key: 'profile', label: 'حسابي', icon: 'user', href: '/profile' },
];

const COURIER: Tab[] = [
  { key: 'orders', label: 'الطلبات', icon: 'orders', href: '/courier' },
  { key: 'earnings', label: 'أرباحي', icon: 'money', href: '/earnings' },
  { key: 'profile', label: 'حسابي', icon: 'user', href: '/profile' },
];

const TABS: Record<'customer' | 'shop' | 'courier', Tab[]> = { customer: CUSTOMER, shop: SHOP, courier: COURIER };

/** شريط التبويبات اللي تحت في كل دور: نفس المكان، واللي شغال عليه الدور هو اللي منوّر. */
export function RoleTabs({
  role,
  active,
  perms: givenPerms,
}: {
  role: 'customer' | 'shop' | 'courier';
  active: RoleTabKey;
  /**
   * الصلاحيات اللي الشاشة نفسها قارتها للتو. لما تيجي من هنا، الشريط ما بيسألش
   * السيرفر تاني عن نفس الحاجة: كان بيعمل كده، فكان في كل شاشة محل نداءين
   * متطابقين للصلاحيات. ولو مش جاية، بيسأل بنفسه زي الأول — من غير أي تخزين،
   * عشان ما يبقاش فيه تبويب شغال على صلاحية قديمة.
   */
  perms?: MyShopPermissions | null;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [perms, setPerms] = useState<MyShopPermissions | null>(givenPerms ?? null);

  // الكاشير مش بيشوف تبويب الفلوس: الفلوس والتكلفة والمكسب لصاحب المحل والمدير.
  useEffect(() => {
    if (givenPerms !== undefined) {
      setPerms(givenPerms);
      return;
    }
    if (role !== 'shop') return;
    let alive = true;
    (async () => {
      const shops = await myShops();
      if (!shops[0]) return;
      const mine = await myShopPermissions(shops[0].id);
      if (alive) setPerms(mine);
    })();
    return () => {
      alive = false;
    };
  }, [role, givenPerms]);

  // المحل: كل تبويب بيتخفي لو الصلاحية مقفولة. صاحب المحل عنده الكل.
  const allowed = (tab: Tab): boolean => {
    if (role !== 'shop' || !perms) return true;
    if (tab.key === 'money') return Boolean(perms.today_money);
    if (tab.key === 'stock') return Boolean(perms.stock_counts) || Boolean(perms.counter_sales);
    if (tab.key === 'products') return Boolean(perms.edit_products);
    if (tab.key === 'orders') return Boolean(perms.orders);
    return true;
  };
  const tabs = TABS[role].filter(allowed);
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom }]}>
      {tabs.map((tab) => {
        const on = tab.key === active;
        return (
          <Tap
            key={tab.key}
            accessibilityLabel={tab.label}
            onPress={() => {
              if (!on) router.replace(tab.href as never);
            }}>
            <View style={styles.tab}>
              <Icon name={tab.icon} size={20} color={on ? color.primary : color.faint} />
              <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
                {tab.label}
              </Text>
            </View>
          </Tap>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    paddingTop: space.sm,
  },
  tab: { alignItems: 'center', justifyContent: 'center', gap: 3, minWidth: 56, minHeight: 44, paddingVertical: 4, paddingHorizontal: 2 },
  label: { ...T.caption, color: color.faint, fontSize: 11.5, letterSpacing: 0 },
  labelOn: { color: color.primary, fontWeight: '800' },
});
