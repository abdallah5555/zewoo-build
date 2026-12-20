import { createElement, useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';

import { Btn, Card, H2, P } from './ui';
import { useI18n } from '../lib/i18n';
import { fullShopVideo, type HelpClip } from '../lib/helpClips';
import { color } from '../design/tokens';

// The walkthrough video, pinned at the top of the shop page: the first thing a
// new shop watches. The URL comes from the help library, so replacing the
// recording is a database row.
export function ShopVideo({ goods = false }: { goods?: boolean }) {
  const { t, text } = useI18n();
  const [clip, setClip] = useState<HelpClip | null>(null);

  useEffect(() => {
    let alive = true;
    fullShopVideo()
      .then((row) => alive && setClip(row))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!clip) return null;

  return (
    <Card>
      <H2 style={text}>{t('videoTitle')}</H2>
      <P muted style={text}>
        {goods
          ? 'أربع دقايق و٤٣ ثانية على التطبيق نفسه: التسجيل، والحاجات، والأوردرات، والفلوس.'
          : t('videoBody')}
      </P>
      {Platform.OS === 'web' ? (
        <View style={{ borderRadius: 14, overflow: 'hidden', backgroundColor: color.ink }}>
          {createElement('video', {
            src: clip.url,
            controls: true,
            playsInline: true,
            preload: 'metadata',
            style: { width: '100%', display: 'block' },
          } as any)}
        </View>
      ) : (
        <Btn label={t('videoOpen')} onPress={() => Linking.openURL(clip.url)} />
      )}
    </Card>
  );
}
