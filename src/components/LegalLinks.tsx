import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Card, H2, Tap } from './ui';
import { Text } from './Text';
import { color, space, type as T } from '../design/tokens';
import { useI18n } from '../lib/i18n';

/**
 * السياسة والشروط لازم يكون لهم طريق من جوه التطبيق. كانوا صفحات على الموقع
 * ومحدش يقدر يوصلهم من الشاشة، وسياسة محدش يقدر يفتحها مش سياسة.
 */
export function LegalLinks() {
  const router = useRouter();
  const { text } = useI18n();
  const rows: { label: string; href: string }[] = [
    { label: 'سياسة الخصوصية', href: '/privacy' },
    { label: 'الشروط والأحكام', href: '/terms' },
    { label: 'حذف الحساب والبيانات', href: '/delete-account' },
    { label: 'مصادر الصور', href: '/photo-credits' },
  ];
  return (
    <Card>
      <H2 style={text}>الخصوصية والشروط</H2>
      <View style={{ gap: space.sm }}>
        {rows.map((row) => (
          <Tap key={row.href} onPress={() => router.push(row.href as never)}>
            <Text style={[text, T.body, { color: color.primary, textDecorationLine: 'underline' }]}>{row.label}</Text>
          </Tap>
        ))}
      </View>
    </Card>
  );
}
