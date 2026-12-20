import { Linking, View } from 'react-native';

import { P, Tap } from './ui';
import { useI18n } from '../lib/i18n';
import { appVersionLabel } from '../lib/appVersion';

/**
 * سطر النسخة في آخر الشاشة: «زيو دليفري · النسخة ٠٫٤٫٨٩».
 *
 * الرقم من `appVersionLabel()` — نفس المصدر اللي الباندل بيتاخد منه
 * (`app.json` عن طريق expo-constants)، مش رقم مكتوب بإيد. عشان أي حد يقدر
 * يتأكد من النسخة اللي قدامه بنفسه، والـQA يثبت على أنهي نسخة اشتغل.
 */
/** صفحة زيو دليفري على فيسبوك — مكانها هنا مرة واحدة، بتظهر في فوتر كل شاشة. */
export const FACEBOOK_URL = 'https://www.facebook.com/share/1AKkEbiD7Q/';

export function VersionFoot() {
  const { ar, text } = useI18n();
  const version = appVersionLabel();
  return (
    <View style={{ paddingVertical: 14, alignItems: 'center' }}>
      <P muted style={[text, { fontSize: 11, opacity: 0.65 }]}>
        {ar ? `زيو دليفري · النسخة ${version}` : `Zewoo Delivery · version ${version}`}
      </P>
      {/* صفحتنا على فيسبوك: لينك واحد في الفوتر بيبان على كل الشاشات اللي
          فيها الفوتر، بدل ما نكرر اللينك في كل شاشة لوحدها. */}
      <Tap
        onPress={() => {
          Linking.openURL(FACEBOOK_URL).catch(() => undefined);
        }}
        accessibilityLabel={ar ? 'صفحتنا على فيسبوك' : 'Our Facebook page'}>
        <P muted style={[text, { fontSize: 11, opacity: 0.75, textDecorationLine: 'underline' }]}>
          {ar ? 'صفحتنا على فيسبوك' : 'Our Facebook page'}
        </P>
      </Tap>
    </View>
  );
}
