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
  // أربع كروت على عرض ٣٩٠ بتضغط الأرقام لحد ما «٢١٠١ جنيه» تنزل سطرين،
  // فبنتقسم صفوف من تلاتة بحد أقصى.
  const rows: Stat[][] = [];
  for (let i = 0; i < items.length; i += 3) rows.push(items.slice(i, i + 3));
  return (
    <View style={{ gap: 10 }}>
      {rows.map((row, index) => (
        <StatLine key={index} items={row} />
      ))}
    </View>
  );
}

function StatLine({ items }: { items: Stat[] }) {
  // صف ناقص بيتكمّل بفراغات بنفس العرض، عشان الكارت الوحيد ما يتمددش على
  // عرض الشاشة ويبان كأنه رقم أهم من التانيين.
  const padded: (Stat | null)[] = [...items];
  while (padded.length < 3) padded.push(null);
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {padded.map((item, index) =>
        item === null ? (
          <View key={`gap-${index}`} style={{ flex: 1 }} />
        ) : (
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
          <Text
            numberOfLines={1}
            style={{
              fontSize: String(item.value).length > 6 ? 17 : 24,
              fontWeight: '800',
              color: item.tone === 'alert' ? color.danger : color.ink,
            }}>
            {item.value}
          </Text>
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.muted, textAlign: 'center' }} numberOfLines={2}>
            {item.label}
          </Text>
        </View>
      ))}
    </View>
  );
}
