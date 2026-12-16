import { useState } from 'react';
import { Image, Linking, Pressable, View, type LayoutChangeEvent } from 'react-native';

import { Text } from './Text';
import { sinceLabel } from '../lib/location';
import { useI18n } from '../lib/i18n';
import { color, space } from '../design/tokens';

const TILE = 256;
const ZOOM = 12;

export type CourierPin = { id: string; name: string; lat: number; lng: number; seen_at: string | null };

function lonToTileX(lon: number): number {
  return ((lon + 180) / 360) * Math.pow(2, ZOOM);
}
function latToTileY(lat: number): number {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, ZOOM);
}
function tileUrl(x: number, y: number): string {
  return `https://tile.openstreetmap.de/${ZOOM}/${x}/${y}.png`;
}

/** دقيقة واكتر من غير تحديث = دبوس رمادي، عشان محدش يفتكر الموقع لحظي وهو قديم. */
const STALE_MINUTES = 6;

/**
 * خريطة الأوبس: كل مندوب دبوس على آخر موقع اتبعت.
 * مربعات OSM عادية، من غير مفتاح ومن غير مكتبة أصلية، فبتشتغل في أي build.
 */
export function CourierPins({ pins, height = 230 }: { pins: CourierPin[]; height?: number }) {
  const [width, setWidth] = useState(340);
  // الخريطة على نت بطيء بتفضل مستطيل فاضي ثانية أو اتنين، والفراغ ده بيتقري
  // كأنها بايظة. سطر التحميل بيختفي أول ما أول بلاطة توصل.
  const [loaded, setLoaded] = useState(0);
  const { t } = useI18n();
  if (pins.length === 0) return null;

  const centerLat = pins.reduce((sum, pin) => sum + pin.lat, 0) / pins.length;
  const centerLng = pins.reduce((sum, pin) => sum + pin.lng, 0) / pins.length;
  const cx = lonToTileX(centerLng);
  const cy = latToTileY(centerLat);
  const baseX = Math.floor(cx);
  const baseY = Math.floor(cy);

  const tiles: { key: string; x: number; y: number; left: number; top: number }[] = [];
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      tiles.push({
        key: `${baseX + dx}-${baseY + dy}`,
        x: baseX + dx,
        y: baseY + dy,
        left: width / 2 + ((baseX + dx - cx) * TILE),
        top: height / 2 + ((baseY + dy - cy) * TILE),
      });
    }
  }

  return (
    <View style={{ gap: space.sm }}>
      <View
        onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
        style={{ height, borderRadius: 16, overflow: 'hidden', backgroundColor: color.line }}>
        {tiles.map((tile) => (
          <Image
            key={tile.key}
            source={{ uri: tileUrl(tile.x, tile.y) }}
            onLoad={() => setLoaded((n) => n + 1)}
            style={{ position: 'absolute', left: tile.left, top: tile.top, width: TILE, height: TILE }}
          />
        ))}
        {loaded === 0 ? (
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: color.muted }}>{t('loadingGeneric')}</Text>
          </View>
        ) : null}
        {pins.map((pin) => {
          const x = width / 2 + (lonToTileX(pin.lng) - cx) * TILE;
          const y = height / 2 + (latToTileY(pin.lat) - cy) * TILE;
          const stale = !pin.seen_at || Date.now() - new Date(pin.seen_at).getTime() > STALE_MINUTES * 60000;
          return (
            <Pressable
              key={pin.id}
              onPress={() =>
                Linking.openURL(`https://www.openstreetmap.org/?mlat=${pin.lat}&mlon=${pin.lng}#map=16/${pin.lat}/${pin.lng}`)
              }
              style={{ position: 'absolute', left: x - 9, top: y - 9, width: 18, height: 18 }}>
              <View
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 9,
                  backgroundColor: stale ? color.faint : color.success,
                  borderWidth: 2,
                  borderColor: color.white,
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={{ gap: 4 }}>
        {pins.map((pin) => {
          const stale = !pin.seen_at || Date.now() - new Date(pin.seen_at).getTime() > STALE_MINUTES * 60000;
          return (
            <View key={`${pin.id}-row`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: stale ? color.faint : color.success }} />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: stale ? color.faint : color.ink }}>{pin.name}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: stale ? color.faint : color.muted, marginInlineStart: 'auto' }}>
                {`آخر تحديث ${sinceLabel(pin.seen_at)}`}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
