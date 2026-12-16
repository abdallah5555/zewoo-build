import { color } from '../design/tokens';
import { createElement, useCallback, useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, View } from 'react-native';

import { P } from './ui';
import {
  adMediaUrl,
  slotAds,
  trackAdClick,
  trackAdView,
  type Ad,
  type AdSlotKey,
} from '../lib/ads';

const ROTATE_MS = 6000;

/**
 * مساحة إعلان واحدة. مفيش مساحة مقفولة، ومفيش إعلان خارج مدته، ومفيش حاجة
 * بتترسم خالص لو المساحة فاضية. الصورة أو الفيديو بيتغيّروا لوحدهم.
 */
export function AdCarousel({ slotKey, height = 170 }: { slotKey: AdSlotKey; height?: number }) {
  const [ads, setAds] = useState<Ad[]>([]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let alive = true;
    slotAds(slotKey)
      .then((list) => {
        if (!alive) return;
        setAds(list);
        setIndex(0);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [slotKey]);

  useEffect(() => {
    if (ads.length < 2) return;
    const timer = setInterval(() => setIndex((current) => (current + 1) % ads.length), ROTATE_MS);
    return () => clearInterval(timer);
  }, [ads.length]);

  const current = ads[index];

  useEffect(() => {
    if (!current) return;
    trackAdView(current.id).catch(() => undefined);
  }, [current]);

  const open = useCallback(() => {
    if (!current) return;
    trackAdClick(current.id).catch(() => undefined);
    if (current.link_url) Linking.openURL(current.link_url).catch(() => undefined);
  }, [current]);

  if (!current) return null;

  const uri = adMediaUrl(current.media_path);
  const isVideo = current.media_type === 'video';

  return (
    <Pressable onPress={open}>
      <View
        style={{
          height,
          borderRadius: 16,
          overflow: 'hidden',
          backgroundColor: color.ink,
          marginBottom: 4,
        }}>
        {isVideo && Platform.OS === 'web' ? (
          createElement('video', {
            src: uri,
            muted: true,
            autoPlay: true,
            loop: true,
            playsInline: true,
            style: { width: '100%', height: '100%', objectFit: 'cover' },
          })
        ) : (
          <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        )}

        {current.title || current.body || current.advertiser ? (
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              paddingHorizontal: 14,
              paddingVertical: 10,
              backgroundColor: 'rgba(15,20,28,0.55)',
            }}>
            {current.title ? (
              <P style={{ color: color.white, fontSize: 16, fontWeight: '700' }}>{current.title}</P>
            ) : null}
            {current.body ? <P style={{ color: color.onDarkSoft, fontSize: 13 }}>{current.body}</P> : null}
            {current.advertiser ? (
              <P style={{ color: color.onDarkMuted, fontSize: 11 }}>{current.advertiser}</P>
            ) : null}
          </View>
        ) : null}
      </View>

      {ads.length > 1 ? (
        <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center', marginBottom: 10 }}>
          {ads.map((ad, dot) => (
            <View
              key={ad.id}
              style={{
                width: dot === index ? 16 : 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: dot === index ? color.primary : color.lineStrong,
              }}
            />
          ))}
        </View>
      ) : (
        <View style={{ height: 6 }} />
      )}
    </Pressable>
  );
}
