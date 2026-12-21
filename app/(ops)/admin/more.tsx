import { View } from 'react-native';
import { router } from 'expo-router';

import { AdminShell } from '../../../src/components/admin/AdminShell';
import { ListRow } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { RoleSwitcher } from '../../../src/components/RoleSwitcher';

/** المزيد مقسّم بأربع مجموعات مسممّاة، عشان العشرين شاشة ما يبقوش قايمة واحدة طويلة. */
const GROUPS: { title: string; sub: string; items: { href: string; icon: string; title: string; sub: string }[] }[] = [
  {
    title: 'الفلوس والتقارير',
    sub: 'اللي بيتحسب وبيتسلّم',
    items: [
      { href: '/admin/money', icon: 'wallet', title: 'الفلوس', sub: 'المستحق للمحلات والمناديب، والمرتجعات' },
      { href: '/admin/reports', icon: 'chart', title: 'التقارير', sub: 'الأوردرات والمبيعات يوم بيوم' },
      { href: '/admin/rates', icon: 'chart', title: 'النسب والخصومات', sub: 'نسبة المنصة وأكواد الخصم، كلها مقفولة' },
      { href: '/admin/debts', icon: 'wallet', title: 'ديون العملاء', sub: 'اللي مردوش بعد الكاش، وبيتحصل على أوردرين' },
      { href: '/admin/distributors', icon: 'user', title: 'الموزّعين', sub: 'الكود والناس والمستحق وتم الدفع' },
      { href: '/admin/subscriptions', icon: 'wallet', title: 'اشتراك المحلات', sub: 'السعر والمدة وحالة كل محل، مقفول على صفر' },
    ],
  },
  {
    title: 'الناس',
    sub: 'العملاء والمناديب اللي بيشتغلوا معانا',
    items: [
      { href: '/admin/customers', icon: 'user', title: 'العملاء', sub: 'أوردراتهم وتقييماتهم' },
      { href: '/admin/ratings', icon: 'sparkle', title: 'التقييمات', sub: 'تقييمات المندوبين والمحلات والعملاء' },
      { href: '/admin/courier-applications', icon: 'scooter', title: 'طلبات مناديب', sub: 'ناس طلبت تشتغل مندوب' },
      { href: '/admin/waitlist', icon: 'clock', title: 'قائمة الانتظار', sub: 'أرقام الناس اللي عايزة التطبيق' },
    ],
  },
  {
    title: 'التشغيل',
    sub: 'المناطق والأسطول والحملات',
    items: [
      { href: '/admin/zones', icon: 'pin', title: 'المناطق والمواعيد', sub: 'السقف النقدي لكل منطقة ومواعيد الشغل' },
      { href: '/admin/fleets', icon: 'scooter', title: 'الأساطيل', sub: 'كباتن ومناديبهم ونسبهم' },
      { href: '/admin/ads', icon: 'megaphone', title: 'الإعلانات', sub: 'مساحات الإعلان والسويتش' },
    ],
  },
  {
    title: 'التواصل والمتابعة',
    sub: 'المحادثات والشاشة السريعة',
    items: [
      { href: '/admin/feedback', icon: 'bell', title: 'كلّمنا', sub: 'مشاكل واقتراحات الناس من داخل التطبيق' },
      { href: '/admin/whatsapp', icon: 'bell', title: 'واتساب', sub: 'كل المحادثات اللي البوت شايلها' },
      { href: '/ops', icon: 'grid', title: 'لوحة التشغيل', sub: 'الشاشة السريعة للمناوب' },
    ],
  },
];

export default function AdminMore() {
  return (
    <AdminShell title="المزيد" subtitle="كل أدوات الإدارة في أربع مجموعات">
      <View style={{ gap: 18 }}>
      <RoleSwitcher />
        {GROUPS.map((group) => (
          <View key={group.title} style={{ gap: 8 }}>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>{group.title}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted }}>{group.sub}</Text>
            </View>
            {group.items.map((item) => (
              <ListRow
                key={item.href}
                icon={item.icon as never}
                title={item.title}
                subtitle={item.sub}
                onPress={() => router.push(item.href as never)}
              />
            ))}
          </View>
        ))}
      </View>
    </AdminShell>
  );
}
