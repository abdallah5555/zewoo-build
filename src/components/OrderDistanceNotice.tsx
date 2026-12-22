/**
 * OrderDistanceNotice — تحذير قبل الدفع إن الأوردر بعيد.
 *
 * المسافة بتتحسب في السلة قبل ما العميل يأكد، ولو عدّت ٧ كم العميل لازم يعرف
 * حاجتين قبل ما يدفع: إن الأوردر ممكن يتأخر، وإنه ممكن ما يلاقيش مندوب خالص
 * فيتلغي — والملغي قبل ما مندوب يستلم مفيهوش أي فلوس عليه.
 *
 * المكوّن مبيدفعش ولا بيمنع: هو سطر واحد بيظهر بس لما المسافة تعدّي الحد،
 * والقرار يفضل للعميل. المسافة المجهولة (null) مش بعيدة — بنسكت بدل ما نخوّف
 * العميل من غير سبب.
 */
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { Badge, P } from './ui';
import { color, radius, space } from '../design/tokens';

/** حد النطاق اللي فوقه الأوردر بيبقى بعيد: ٧ كم. */
export const FAR_ORDER_KM = 7;

export type OrderDistanceNoticeProps = {
  /** مسافة التوصيل بالكيلو زي ما السلة حسبتها. null أو undefined = لسه مش معروفة. */
  distanceKm: number | null | undefined;
  /** الحد اللي فوقه التحذير بيظهر. الافتراضي ٧ كم. */
  limitKm?: number;
  style?: ViewStyle;
};

/** ٩.٥ مش ٩.٥٠٠٠٠٠١، و٨ مش ٨.٠ */
function kmLabel(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function OrderDistanceNotice({ distanceKm, limitKm = FAR_ORDER_KM, style }: OrderDistanceNoticeProps) {
  if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm <= limitKm) return null;

  return (
    <View style={[styles.wrap, style]}>
      <Badge label={`المسافة ${kmLabel(distanceKm)} كم`} tone="warn" />
      <P style={styles.body}>ممكن يتأخر، أو مفيش مندوب يخده فيتلغي الأوردر من غير أي خسارة.</P>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: color.warnSoft,
    borderRadius: radius.md,
    padding: space.md,
    gap: space.xs,
  },
  // warnInk على warnSoft: النص المقروء على الخلفية الدافية، مش الـwarn الغامق.
  body: { color: color.warnInk },
});

export default OrderDistanceNotice;
