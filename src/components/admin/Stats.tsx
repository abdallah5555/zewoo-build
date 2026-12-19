import { View } from 'react-native';

import { Text } from '../Text';
import { color, radius, shadow } from '../../design/tokens';

/**
 * صف أرقام لوحة الإدارة — نفس شكل الصفحة الرئيسية: كارت أبيض، رقم كبير،
 * وصف صغير تحته، ورقم «محتاج تدخل» بلون تحذيري. الأرقام بتتقرا من اليمين
 * للشمال بترتيب المصفوفة، فمين بيستدعيها هو اللي بيحدد الترتيب.
 */
export type Stat = { label: string; value: string | number; tone?: 'alert' };

export function StatRow({ items }: { items: Stat[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {items.map((item) => (
        <View
          key={item.label}
          style={{
            flex: 1,
            alignItems: 'center',
            gap: 2,
            paddingVertical: 12,
            backgroundColor: color.surface,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: color.line,
            ...shadow.card,
          }}>
          <Text style={{ fontSize: 24, fontWeight: '800', color: item.tone === 'alert' ? color.danger : color.ink }}>
            {item.value}
          </Text>
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.muted }} numberOfLines={1}>
            {item.label}
          </Text>
        </View>
      ))}
    </View>
  );
}
