import { useMemo, useRef, useState } from 'react';
import { Image, PanResponder, Pressable, TextInput, View, type LayoutChangeEvent } from 'react-native';

import { looksLikeLink, parseCoords, searchPlace, type Place } from '../lib/geocode';
import { useI18n } from '../lib/i18n';
import { Text } from './Text';
import { color } from '../design/tokens';

const TILE = 256;
const MIN_ZOOM = 13;
const MAX_ZOOM = 19;
const DEFAULT_ZOOM = 16;

function lonToTileX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * Math.pow(2, zoom);
}

function latToTileY(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, zoom);
}

function tileXToLon(x: number, zoom: number): number {
  return (x / Math.pow(2, zoom)) * 360 - 180;
}

function tileYToLat(y: number, zoom: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / Math.pow(2, zoom)))) * 180) / Math.PI;
}

function wrapX(x: number, zoom: number): number {
  const count = Math.pow(2, zoom);
  return ((x % count) + count) % count;
}

function tileUrl(x: number, y: number, zoom: number): string {
  return `https://tile.openstreetmap.de/${zoom}/${x}/${y}.png`;
}

/**
 * خريطة OpenStreetMap (سيرفر tile.openstreetmap.de، من غير مفتاح) من غير مفتاح ومن غير مكتبة أصلية: مربعات صور عادية،
 * فبتشتغل في أي build. الدبوس في النص، واللي بيتحرك هو الخريطة تحته بالسحب،
 * والنقطة اللي بتتسجل هي مركز الشاشة بالظبط. دوسة واحدة كمان بتحرّك النقطة
 * للمكان اللي دوس عليه.
 */
export function MapPin({
  lat,
  lon,
  height = 170,
  onPick,
  busy,
}: {
  lat: number;
  lon: number;
  height?: number;
  onPick?: (lat: number, lon: number) => void;
  busy?: boolean;
}) {
  const [width, setWidth] = useState(320);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const start = useRef({ cx: 0, cy: 0 });
  // مكان الخريطة على الشاشة: على الويب أحداث الماوس مبتبعتش locationX،
  // فبنحسب النقطة من إحداثيات المؤشر ناقص مكان الخريطة.
  const box = useRef<React.ComponentRef<typeof View> | null>(null);
  const offset = useRef({ x: 0, y: 0 });
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState('');
  const [results, setResults] = useState<Place[]>([]);

  // اللزق قبل البحث: لو النص إحداثيات أو لينك جواه إحداثيات، النقطة بتتحرك على
  // طول من غير أي طلب نت. البحث بالاسم مش بيتبعت مع كل حرف — دوسة واحدة بس،
  // عشان ما نضربش Nominatim بطلب لكل حرف (قاعدتهم: طلب في الثانية).
  const runSearch = async () => {
    const text = query.trim();
    if (!text) return;
    const direct = parseCoords(text);
    if (direct) {
      onPick?.(direct.lat, direct.lon);
      setResults([]);
      setQuery('');
      setSearchMsg(t('mapSearchPasted'));
      return;
    }
    if (looksLikeLink(text)) {
      setResults([]);
      setSearchMsg(t('mapSearchLink'));
      return;
    }
    setSearching(true);
    setSearchMsg('');
    setResults([]);
    try {
      const found = await searchPlace(text, { lat, lon });
      if (found.length === 0) setSearchMsg(t('mapSearchNone'));
      else setResults(found);
    } catch {
      setSearchMsg(t('mapSearchFail'));
    } finally {
      setSearching(false);
    }
  };

  const cx = lonToTileX(lon, zoom);
  const cy = latToTileY(lat, zoom);

  const pan = useMemo(
    () =>
      PanResponder.create({
        // الخريطة بتاخد اللمسة قبل أي ScrollView حواليها. من غير الـcapture ده،
        // ScrollView الأب بياخد الإيماءة أول ما الصباع يتحرك بكسل، والخريطة بتاخد
        // terminate بدل release، فالدبوس ما بيتحطش والناس فاكرة إن الخريطة بايظة.
        onStartShouldSetPanResponder: () => !!onPick,
        onStartShouldSetPanResponderCapture: () => !!onPick,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          !!onPick && Math.abs(gesture.dx) + Math.abs(gesture.dy) > 4,
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          !!onPick && Math.abs(gesture.dx) + Math.abs(gesture.dy) > 4,
        onPanResponderGrant: () => {
          start.current = { cx: lonToTileX(lon, zoom), cy: latToTileY(lat, zoom) };
          setDrag({ dx: 0, dy: 0 });
        },
        onPanResponderMove: (_event, gesture) => setDrag({ dx: gesture.dx, dy: gesture.dy }),
        onPanResponderRelease: (event, gesture) => {
          if (!onPick) return;
          const moved = Math.abs(gesture.dx) + Math.abs(gesture.dy);
          setDrag({ dx: 0, dy: 0 });
          if (moved > 6) {
            // سحب: الخريطة اتحركت تحت الدبوس، والنقطة بقت مركز الشاشة.
            const nx = start.current.cx - gesture.dx / TILE;
            const ny = start.current.cy - gesture.dy / TILE;
            onPick(tileYToLat(ny, zoom), tileXToLon(nx, zoom));
            return;
          }
          // دوسة: النقطة تروح للمكان اللي اتلمس.
          const native = event.nativeEvent as { locationX?: number; locationY?: number };
          const x = typeof native.locationX === 'number' ? native.locationX : gesture.x0 - offset.current.x;
          const y = typeof native.locationY === 'number' ? native.locationY : gesture.y0 - offset.current.y;
          if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return;
          onPick(tileYToLat(cy + (y - height / 2) / TILE, zoom), tileXToLon(cx + (x - width / 2) / TILE, zoom));
        },
        onPanResponderTerminate: () => setDrag({ dx: 0, dy: 0 }),
      }),
    [lat, lon, zoom, onPick, width, height, cx, cy],
  );

  const tiles: { key: string; url: string; left: number; top: number }[] = [];
  {
    // cx/cy في وحدات البلاطة، فلازم نضربهم في 256 عشان يبقوا بكسل.
    const left = cx * TILE - width / 2 - drag.dx;
    const top = cy * TILE - height / 2 - drag.dy;
    const firstX = Math.floor(left / TILE);
    const firstY = Math.floor(top / TILE);
    const cols = Math.ceil(width / TILE) + 1;
    const rows = Math.ceil(height / TILE) + 1;
    const maxY = Math.pow(2, zoom);
    for (let i = 0; i < cols; i += 1) {
      for (let j = 0; j < rows; j += 1) {
        const x = firstX + i;
        const y = firstY + j;
        if (y < 0 || y >= maxY) continue;
        tiles.push({
          key: `${zoom}/${x}/${y}`,
          url: tileUrl(wrapX(x, zoom), y, zoom),
          left: x * TILE - left,
          top: y * TILE - top,
        });
      }
    }
  }

  // شريط البحث بره صندوق الخريطة: الصندوق بيسحب اللمسة قبل أي عنصر جواه
  // (عشان السحب يشتغل جوه ScrollView)، فلو الحقل جواه مش هيتفعّل.
  const searchBar = onPick ? (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
        <TextInput
          testID="map-search"
          value={query}
          onChangeText={(value) => {
            setQuery(value);
            if (searchMsg) setSearchMsg('');
          }}
          onSubmitEditing={() => void runSearch()}
          returnKeyType="search"
          placeholder={t('mapSearchPlaceholder')}
          placeholderTextColor={color.placeholder}
          style={{
            flex: 1,
            height: 38,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: color.lineCool,
            backgroundColor: color.white,
            paddingHorizontal: 10,
            fontSize: 12.5,
            color: color.ink,
            textAlign: 'right',
          }}
        />
        <Pressable
          testID="map-search-go"
          onPress={() => void runSearch()}
          disabled={searching}
          style={{
            height: 38,
            paddingHorizontal: 12,
            borderRadius: 10,
            backgroundColor: color.mapAccent,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: searching ? 0.6 : 1,
          }}>
          <Text style={{ fontSize: 12.5, fontWeight: '800', color: color.white }}>{searching ? t('mapSearching') : t('mapSearchGo')}</Text>
        </Pressable>
      </View>
      {searchMsg ? (
        <Text testID="map-search-msg" style={{ fontSize: 11.5, fontWeight: '600', color: color.warnInk }}>
          {searchMsg}
        </Text>
      ) : null}
      {results.length > 0 ? (
        <View style={{ borderWidth: 1, borderColor: color.lineCool, borderRadius: 10, backgroundColor: color.white, overflow: 'hidden' }}>
          {results.map((place, index) => (
            <Pressable
              key={`${place.lat},${place.lon},${index}`}
              testID={`map-result-${index}`}
              onPress={() => {
                onPick?.(place.lat, place.lon);
                setResults([]);
                setQuery('');
                // اختيار نتيجة بحث مش «إحداثيات اتقرت» — الرسالة لازم تقول اللي حصل.
                setSearchMsg(t('mapSearchPicked'));
              }}
              style={{
                paddingVertical: 8,
                paddingHorizontal: 10,
                borderTopWidth: index === 0 ? 0 : 1,
                borderTopColor: color.line,
              }}>
              <Text numberOfLines={2} style={{ fontSize: 11.5, fontWeight: '600', color: color.ink }}>
                {place.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  ) : null;

  return (
    <View style={{ gap: 6 }}>
      {searchBar}
      <View
      ref={box}
      testID="map-box"
      onLayout={(event: LayoutChangeEvent) => {
        setWidth(event.nativeEvent.layout.width);
        box.current?.measureInWindow((x, y) => {
          offset.current = { x, y };
        });
      }}
      {...pan.panHandlers}
      style={{
        height,
        borderRadius: 14,
        overflow: 'hidden',
        backgroundColor: color.mapBg,
        // على الويب: من غير touchAction:none المتصفح بيحوّل أي سحب على الخريطة
        // لتمرير الصفحة، واللمسة بتتلغي قبل ما توصل للخريطة.
        touchAction: 'none',
        userSelect: 'none',
      } as never}>
      {tiles.map((tile) => (
        <Image
          key={tile.key}
          source={{ uri: tile.url }}
          style={{ position: 'absolute', left: tile.left, top: tile.top, width: TILE, height: TILE }}
          accessible={false}
        />
      ))}
      <View
        testID="map-pin"
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: width / 2 - 13,
          top: height / 2 - 26,
          width: 26,
          height: 26,
          borderRadius: 13,
          backgroundColor: color.mapAccent,
          borderWidth: 3,
          borderColor: color.white,
        }}
      />
      {onPick ? (
        <View style={{ position: 'absolute', insetInlineEnd: 8, top: 8, gap: 6 }}>
          <Pressable
            testID="map-zoom-in"
            onPress={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))}
            hitSlop={4}
            style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(255,255,255,.94)', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: color.ink }}>+</Text>
          </Pressable>
          <Pressable
            testID="map-zoom-out"
            onPress={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))}
            hitSlop={4}
            style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(255,255,255,.94)', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: color.ink }}>−</Text>
          </Pressable>
        </View>
      ) : null}
      <View
        pointerEvents="none"
        style={{ position: 'absolute', insetInlineStart: 6, bottom: 4, backgroundColor: 'rgba(255,255,255,.82)', paddingHorizontal: 5, borderRadius: 6 }}>
        <Text style={{ fontSize: 9, fontWeight: '600', color: color.muted }}>© OpenStreetMap contributors</Text>
      </View>
      </View>
    </View>
  );
}
