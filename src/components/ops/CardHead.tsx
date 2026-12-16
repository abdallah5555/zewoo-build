import { StyleSheet, View } from 'react-native';

import { color } from '../../design/tokens';
import { Icon } from '../Icon';
import { H2, Tap } from '../ui';

/**
 * عنوان كارت في لوحة الإدارة وجنبه ⓘ بيفتح الشرح.
 * اتنقل من `app/(ops)/ops.tsx` من غير تغيير في السلوك.
 * مقاس الزرار هنا ملك الكارت (٤٠×٤٠ بنفس الشكل) — زرار الهيدر فوق عنده
 * نسخته في الشاشة. اتكرر مرتين عن قصد بدل ملف أنماط مشترك بيخدم استخراج
 * مكوّن واحد ويخلّي كل تعديل شكل بعد كده سؤال بين ملفات.
 */
export function CardHead({
  title,
  infoLabel,
  onInfo,
}: {
  title: string;
  infoLabel?: string;
  onInfo?: () => void;
}) {
  return (
    <View style={styles.cardHead}>
      <H2>{title}</H2>
      {onInfo ? (
        <Tap onPress={onInfo} accessibilityLabel={infoLabel ?? title}>
          <View style={styles.infoBtn}>
            <Icon name="info" size={16} color={color.ink} />
          </View>
        </Tap>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  infoBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
