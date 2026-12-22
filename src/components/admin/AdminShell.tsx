/**
 * قشرة لوحة الإدارة: سايدبار + توب بار + مساحة محتوى.
 * على الديسكتوب بتشتغل بجدول كامل، وعلى الموبايل بترجع لبار علوي بسيط.
 */
import { ReactNode } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, money, radius, shadow, space } from '../../design/tokens';
import { Icon, type IconName } from '../Icon';
import { Text } from '../Text';
import { Tap } from '../ui';

type NavItem = { href: string; label: string; icon: IconName; badge?: number };

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'نظرة عامة',
    items: [
      { href: '/admin', label: 'الرئيسية', icon: 'grid' },
      { href: '/admin/reports', label: 'التقارير', icon: 'chart' },
      { href: '/admin/team', label: 'الفريق', icon: 'sparkle' },
    ],
  },
  {
    group: 'العمليات',
    items: [
      { href: '/admin/orders', label: 'الطلبات', icon: 'orders' },
      { href: '/admin/shops', label: 'المحلات', icon: 'store' },
      { href: '/admin/couriers', label: 'المندوبين', icon: 'scooter' },
      { href: '/admin/whatsapp', label: 'واتساب', icon: 'bell' },
    ],
  },
  {
    group: 'الفلوس والناس',
    items: [
      { href: '/admin/money', label: 'الفلوس', icon: 'wallet' },
      { href: '/admin/customers', label: 'العملاء', icon: 'user' },
      { href: '/admin/zones', label: 'المناطق والمواعيد', icon: 'pin' },
      { href: '/admin/ratings', label: 'التقييمات', icon: 'sparkle' },
      { href: '/admin/debts', label: 'ديون العملاء', icon: 'wallet' },
      { href: '/admin/distributors', label: 'الموزّعين', icon: 'user' },
      { href: '/admin/courier-fees', label: 'مصاريف المناديب', icon: 'wallet' },
    ],
  },
];

export function AdminShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 900;
  const pathname = usePathname();

  if (!wide) {
    const tabs: { href: string; label: string; icon: IconName }[] = [
      { href: '/admin', label: 'النهاردة', icon: 'home' },
      { href: '/admin/orders', label: 'الطلبات', icon: 'orders' },
      { href: '/admin/shops', label: 'المحلات', icon: 'store' },
      { href: '/admin/couriers', label: 'المندوبين', icon: 'scooter' },
    ];
    return (
      <View style={{ flex: 1, backgroundColor: color.bg }}>
        <View style={[styles.mobileBar, { paddingTop: space.md + insets.top }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: color.ink }}>{title}</Text>
            {/* سطر واحد كان بيقص عنوان الصفحة الفرعي عند ٣٢٠ (٢٠٥ محتاجة و٢٠٢ متاحة
                في /admin/money). سطرين في الهيدر أرحم من «اللي ماشي في الخزنة، واللي…». */}
            {subtitle ? <Text style={{ fontSize: 11.5, color: color.muted, fontWeight: '600' }} numberOfLines={2}>{subtitle}</Text> : null}
          </View>
          {actions}
        </View>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 96 + insets.bottom }}>
          {children}
        </ScrollView>
        <View style={[styles.tabbar, { height: 62 + insets.bottom, paddingBottom: 6 + insets.bottom }]}>
          {tabs.map((tab) => {
            const active = pathname === tab.href || (tab.href !== '/admin' && pathname?.startsWith(tab.href));
            return (
              <Tap key={tab.href} onPress={() => router.push(tab.href as never)} accessibilityLabel={tab.label}>
                <View style={styles.tab}>
                  <Icon name={tab.icon} size={21} color={active ? color.primary : color.faint} />
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? color.primary : color.faint }}>{tab.label}</Text>
                </View>
              </Tap>
            );
          })}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.side}>
        <View style={styles.brand}>
          <View>
            <Text style={{ color: color.white, fontSize: 16, fontWeight: '800' }}>زيو دليفري</Text>
            <Text style={{ color: 'rgba(255,255,255,.5)', fontSize: 10.5, fontWeight: '600' }}>لوحة الإدارة</Text>
          </View>
        </View>

        <ScrollView showsVerticalScrollIndicator={false}>
          {NAV.map((section) => (
            <View key={section.group} style={{ gap: 2, marginBottom: 18 }}>
              <Text style={styles.groupLabel}>{section.group}</Text>
              {section.items.map((item) => {
                const active = pathname === item.href || (item.href !== '/admin' && pathname?.startsWith(item.href));
                return (
                  <Tap key={item.href} onPress={() => router.push(item.href as never)} accessibilityLabel={item.label}>
                    <View style={[styles.navItem, active && styles.navItemActive]}>
                      {active ? <View style={styles.navBar} /> : null}
                      <Icon name={item.icon} size={18} color={active ? color.white : 'rgba(255,255,255,.62)'} />
                      <Text style={[styles.navLabel, active && { color: color.white }]}>{item.label}</Text>
                      {item.badge ? <View style={styles.navBadge}><Text style={styles.navBadgeText}>{item.badge}</Text></View> : null}
                    </View>
                  </Tap>
                );
              })}
            </View>
          ))}
        </ScrollView>

        <Tap onPress={() => router.push('/ops' as never)} accessibilityLabel="لوحة التشغيل">
          <View style={styles.sideFoot}>
            <Icon name="scooter" size={16} color="rgba(255,255,255,.7)" />
            <Text style={{ color: 'rgba(255,255,255,.8)', fontSize: 12.5, fontWeight: '600' }}>لوحة التشغيل</Text>
          </View>
        </Tap>
      </View>

      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.top}>
          <View style={styles.search}>
            <Icon name="search" size={16} color={color.faint} />
            <Text style={{ fontSize: 13, color: color.faint }}>دوّر بكود طلب، اسم، أو رقم</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginInlineStart: 'auto' }}>
            {actions}
            <View style={styles.iconBtn}><Icon name="refresh" size={17} color={color.ink} /></View>
            <View style={styles.avatar}><Text style={{ color: color.primaryDark, fontWeight: '800' }}>إ</Text></View>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 25, fontWeight: '800', color: color.ink, letterSpacing: -0.4 }}>{title}</Text>
            {subtitle ? <Text style={{ fontSize: 13, color: color.muted, fontWeight: '600' }}>{subtitle}</Text> : null}
          </View>
          {children}
        </ScrollView>
      </View>
    </View>
  );
}

/** كارت رقم كبير: تسمية فوق، رقم، وسطر تحت. */
export function Kpi({ label, value, hint, tone = 'neutral' }: { label: string; value: string; hint?: string; tone?: 'neutral' | 'owed' | 'earned' | 'alert' }) {
  const valueColor = tone === 'owed' ? money.owed : tone === 'earned' ? money.earned : tone === 'alert' ? color.danger : color.ink;
  return (
    <View style={styles.kpi}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={[styles.kpiValue, { color: valueColor }]}>{value}</Text>
      {hint ? <Text style={styles.kpiHint}>{hint}</Text> : null}
    </View>
  );
}

const styles = {
  tabbar: { position: 'absolute' as const, insetInlineStart: 0, insetInlineEnd: 0, bottom: 0, flexDirection: 'row' as const, justifyContent: 'space-around' as const, alignItems: 'center' as const, height: 62, backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.line, paddingBottom: 6 },
  tab: { alignItems: 'center' as const, justifyContent: 'center' as const, gap: 3, minWidth: 64, paddingTop: 8 },
  mobileBar: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: color.surface, borderBottomWidth: 1, borderBottomColor: color.line },
  root: { flex: 1, flexDirection: 'row' as const, backgroundColor: color.bg, minHeight: '100%' as unknown as number },
  side: { width: 252, backgroundColor: color.ink, paddingTop: 22, paddingBottom: 16 },
  brand: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, paddingHorizontal: 18, paddingBottom: 22 },
  groupLabel: { fontSize: 10, fontWeight: '700' as const, color: 'rgba(255,255,255,.34)', letterSpacing: 1.4, paddingHorizontal: 18, paddingVertical: 8 },
  navItem: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, paddingVertical: 10, paddingHorizontal: 18, position: 'relative' as const },
  navItemActive: { backgroundColor: 'rgba(255,255,255,.08)' },
  navBar: { position: 'absolute' as const, insetInlineStart: 0, top: 8, bottom: 8, width: 3, borderTopEndRadius: 3, borderBottomEndRadius: 3, backgroundColor: color.primary },
  navLabel: { fontSize: 13.5, fontWeight: '600' as const, color: 'rgba(255,255,255,.62)' },
  navBadge: { marginInlineStart: 'auto' as const, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: color.primary, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 6 },
  navBadgeText: { color: color.white, fontSize: 11, fontWeight: '800' as const },
  sideFoot: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8, marginTop: 8, paddingHorizontal: 18, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,.08)' },
  top: { height: 64, backgroundColor: color.surface, borderBottomWidth: 1, borderBottomColor: color.line, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 14, paddingHorizontal: 24 },
  search: { width: 330, height: 38, borderRadius: 12, backgroundColor: color.bg, borderWidth: 1, borderColor: color.line, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8, paddingHorizontal: 12 },
  iconBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, alignItems: 'center' as const, justifyContent: 'center' as const },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: color.primarySoft, alignItems: 'center' as const, justifyContent: 'center' as const },
  content: { padding: 24, gap: 18, paddingBottom: 56, maxWidth: 1320, width: '100%' as const },
  kpi: { flex: 1, minWidth: 150, backgroundColor: color.surface, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, padding: 16, gap: 4, ...shadow.card },
  kpiLabel: { fontSize: 11.5, fontWeight: '700' as const, color: color.muted, letterSpacing: 0.2 },
  kpiValue: { fontSize: 27, fontWeight: '800' as const, letterSpacing: -0.6 },
  kpiHint: { fontSize: 11.5, color: color.faint, fontWeight: '600' as const },
};
