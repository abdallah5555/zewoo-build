import { View } from 'react-native';

import { P } from './ui';
import { useI18n } from '../lib/i18n';
import { appVersionLabel } from '../lib/appVersion';

/**
 * سطر النسخة في آخر الشاشة: «زيو دليفري · النسخة ٠٫٤٫٨٩».
 *
 * الرقم من `appVersionLabel()` — نفس المصدر اللي الباندل بيتاخد منه
 * (`app.json` عن طريق expo-constants)، مش رقم مكتوب بإيد. عشان أي حد يقدر
 * يتأكد من النسخة اللي قدامه بنفسه، والـQA يثبت على أنهي نسخة اشتغل.
 */
export function VersionFoot() {
  const { ar, text } = useI18n();
  const version = appVersionLabel();
  return (
    <View style={{ paddingVertical: 14, alignItems: 'center' }}>
      <P muted style={[text, { fontSize: 11, opacity: 0.65 }]}>
        {ar ? `زيو دليفري · النسخة ${version}` : `Zewoo Delivery · version ${version}`}
      </P>
    </View>
  );
}
