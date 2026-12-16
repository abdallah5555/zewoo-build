import { useCallback, useState } from 'react';
import { Image, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Card, Empty, H1, H2, Loading, P, Screen, SectionTitle, Tap } from '../../src/components/ui';
import { AdCarousel } from '../../src/components/AdCarousel';
import { RoleTabs } from '../../src/components/RoleTabs';
import { useI18n } from '../../src/lib/i18n';
import { activeZone, listZoneShops, type Shop } from '../../src/lib/shops';
import { color, space, type as T } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';
import { Icon } from '../../src/components/Icon';

/** العروض: كل اللي المحلات شايلاه دلوقتي في مكان واحد، من غير ما تدوّر. */
export default function Offers() {
  const { text, row } = useI18n();
  const router = useRouter();
  const [shops, setShops] = useState<Shop[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        try {
          const zone = await activeZone();
          setShops(zone ? await listZoneShops(zone.id) : []);
        } finally {
          setLoading(false);
        }
      })();
    }, []),
  );

  if (loading) return <Loading />;
  const open = shops.filter((shop) => shop.is_open);

  return (
    <Screen footer={<RoleTabs role="customer" active="offers" />}>
      <H1 style={text}>عروض النهاردة</H1>
      <P muted style={text}>عروض المحلات المفتوحة في منطقتك، وبتتحدث كل يوم.</P>
      <AdCarousel slotKey="home_carousel" />
      <SectionTitle>محلات عليها عروض</SectionTitle>
      {open.length === 0 ? (
        <Empty icon="store" title="مفيش عروض دلوقتي" />
      ) : (
        open.map((shop) => (
          <Tap key={shop.id} onPress={() => router.push(`/shop/${shop.id}`)}>
            <View style={[row, { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: 14, padding: space.md, alignItems: 'center', gap: space.md }]}>
              {shop.logo_url ? (
                <Image source={{ uri: shop.logo_url }} style={{ width: 40, height: 40, borderRadius: 12 }} />
              ) : (
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="store" size={22} color={color.warn} />
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[T.h3, text]} numberOfLines={1}>{shop.name}</Text>
                {/* عنوان البيت ما بيتطبعش لعميل. مطبخ بيتي بيتعرض بالكلمة اللي
                    هي عليها، والعنوان الكامل بيروح للمندوب اللي شايل الأوردر. */}
                <Text style={[T.small, text, { color: color.muted }]} numberOfLines={1}>
                  {shop.seller_kind === 'home_kitchen' ? 'أكل بيتي' : shop.address_text}
                </Text>
              </View>
              <Badge label={shop.is_open ? 'مفتوح' : 'مقفول'} tone={shop.is_open ? 'ok' : 'danger'} />
            </View>
          </Tap>
        ))
      )}
    </Screen>
  );
}
