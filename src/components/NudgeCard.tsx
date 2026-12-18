import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Btn, Card, Tap } from './ui';
import { Text } from './Text';
import { Icon } from './Icon';
import { markNudgeShown, pickNudge, type Nudge } from '../lib/nudges';
import { color, space } from '../design/tokens';

/** كارت التشجيع: رسالة واحدة على حاجة حقيقية، وزرار واحد ينفّذها. */
export function NudgeCard({ role }: { role: 'customer' | 'shop' | 'courier' }) {
  const router = useRouter();
  const [nudge, setNudge] = useState<Nudge | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let alive = true;
    pickNudge(role).then((next) => {
      if (!alive || !next) return;
      // بنعلّم إنه اتشاف وقت العرض مش وقت الحساب، عشان ما يتحرقش قبل ما يبان.
      markNudgeShown(next.key).catch(() => {});
      setNudge(next);
    });
    return () => {
      alive = false;
    };
  }, [role]);

  if (!nudge || hidden) return null;

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="sparkle" size={17} color={color.warnInk} />
        </View>
        <Text style={{ flex: 1, fontSize: 14.5, fontWeight: '800', color: color.ink }}>{nudge.title}</Text>
        {/* «اقفل» كانت كلمة على حرف الكارت شكلها لينك نص، والزرار مش واضح إنه
            بيشيل الكارت. بقى ✕ صغيرة في الركن بشكل زرار. */}
        <Tap onPress={() => setHidden(true)} accessibilityLabel="اقفل">
          <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="close" size={13} color={color.muted} />
            </View>
          </View>
        </Tap>
      </View>
      <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, marginTop: 6 }}>{nudge.body}</Text>
      <Btn label={nudge.action} small onPress={() => router.push(nudge.href as never)} style={{ marginTop: space.sm, alignSelf: 'flex-start' }} />
    </Card>
  );
}
