/** علامة التطبيق: ملف العميل زي ما هو. */
import { Image, View } from 'react-native';

import { color } from '../design/tokens';
import { Text } from './Text';

export function PinMark({ size = 44 }: { size?: number }) {
  return (
    <Image
      source={require('../../assets/brand-mark.png')}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      resizeMode="contain"
    />
  );
}

export function Logo({ size = 44, tagline }: { size?: number; tagline?: string }) {
  // العلامة بقت صورة العميل زي ما هي: المندوب على العجلة، والعجلتين حرفين o.
  // أبعادها 1344×756، فالعرض بيطلع من الطول بنفس النسبة بدل ما الصورة تتقص.
  const width = Math.round(size * (1344 / 756));
  return (
    <View style={{ alignItems: 'flex-start', gap: 4 }}>
      <Image
        source={require('../../assets/brand/zewoo-lockup.png')}
        style={{ width, height: size }}
        resizeMode="contain"
      />
      {tagline ? <Text style={{ fontSize: 12.5, color: color.muted, fontWeight: '600' }}>{tagline}</Text> : null}
    </View>
  );
}
