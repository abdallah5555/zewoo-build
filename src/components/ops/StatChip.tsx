import { View, type ViewStyle } from 'react-native';

import { color } from '../../design/tokens';
import { useI18n } from '../../lib/i18n';
import { StyleSheet } from 'react-native';
import { Tap } from '../ui';
import { Text } from '../Text';

/**
 * رقم واحد في كارت «اللي مستني منك» في لوحة الإدارة.
 * اتنقل من `app/(ops)/ops.tsx` من غير أي تغيير في السلوك: نفس المقاسات،
 * ونفس القاعدة إن الغلاف والزرار نفس العرض عشان النسب المئوية ما تنهارش.
 */
export function StatChip({
  label,
  value,
  alert,
  wide,
  onPress,
  active,
}: {
  label: string;
  value: number;
  alert?: boolean;
  wide?: boolean;
  onPress?: () => void;
  active?: boolean;
}) {
  // The number and its label read as one block at the start edge, so a chip
  // never reads diagonally with the number on one side and the label on the other.
  const { text } = useI18n();
  const align = { textAlign: text.textAlign } as const;
  // مقاس الشيب لازم يبقى على الغلاف نفسه. لما حطينا الشيب جوّه Tap بدون
  // مقاس، الغلاف أخد عرض المحتوى، والنسب المئوية جوّه انهارت على عمود ضيق
  // حرف ورا حرف. دلوقتي الغلاف والزرار نفس المقاس، والاتنين بيلفّوا بنفس القاعدة.
  const box: ViewStyle[] = [
    styles.chip,
    ...(wide ? [styles.chipWide] : []),
    ...(alert ? [styles.chipAlert] : []),
    ...(active ? [styles.chipActive] : []),
  ];
  const body = (
    <>
      <Text style={[styles.chipValue, align, alert && styles.chipValueAlert]}>{value}</Text>
      <Text style={[styles.chipLabel, align]}>{label}</Text>
    </>
  );
  // الرقم اللي بيقول «محتاج تدخّل» لازم يوريك مين محتاج تدخّل. الشيب بيتحوّل
  // لفلتر بدل ما يبقى رقم بيوعد بحاجة الشاشة مش بتوريها.
  return onPress ? (
    <Tap onPress={onPress} accessibilityLabel={label} style={box}>
      {body}
    </Tap>
  ) : (
    <View style={box}>{body}</View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minWidth: '47%',
    maxWidth: '49%',
    flexBasis: '47%',
    flexGrow: 1,
    flexShrink: 0,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 2,
  },
  chipWide: { flexBasis: '100%', maxWidth: '100%' },
  chipAlert: { borderColor: color.lineStrong, backgroundColor: color.warnSoft },
  chipActive: { borderColor: color.ink, borderWidth: 2 },
  chipValue: { fontSize: 24, fontWeight: '800', color: color.ink },
  chipValueAlert: { color: color.warn },
  chipLabel: { fontSize: 11.5, fontWeight: '600', color: color.muted },
});
