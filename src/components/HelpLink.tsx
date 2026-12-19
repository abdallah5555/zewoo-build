import { useRouter } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { useI18n } from '../lib/i18n';
import { color } from '../design/tokens';

/**
 * سطر مساعدة هادي على شاشة فيها مشكلة: بيفتح المقال اللي بيخص الحالة بس،
 * مش المكتبة كلها، عن طريق /help?slug=<slug>.
 */
export function HelpLink({ slug, text }: { slug: string; text: string }) {
  const router = useRouter();
  const { text: dirText } = useI18n();
  return (
    <Pressable onPress={() => router.push(`/help?slug=${slug}` as never)} hitSlop={8}>
      {/* من غير خط تحت: الخط كان بيبان كأنه شرطة زايدة بعد علامة الاستفهام. */}
      <Text style={[dirText, { color: color.primary, fontSize: 13, fontWeight: '700' }]}>{text}</Text>
    </Pressable>
  );
}
