import { useCallback, useState } from 'react';
import { Image, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Card, Empty, H1, H2, Loading, P, Screen, SectionTitle, Tap } from '../../src/components/ui';
import { AdCarousel } from '../../src/components/AdCarousel';
import { RoleTabs } from '../../src/components/RoleTabs';
import { useI18n } from '../../src/lib/i18n';
import type { Shop } from '../../src/lib/shops';
import { openBadge } from '../../src/lib/shopHours';
import { homeFeed } from '../../src/lib/homeFeed';
import { color, space, type as T } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';
import { Icon } from '../../src/components/Icon';

/** العروض: كل اللي المحلات شايلاه دلوقتي في مكان واحد، من غير ما تدوّر. */
export default function Offers() {
  const { t, text, row } = useI18n();
  const router = useRouter();
  const [shops, setShops] = useState<Shop[]>([]);
  // «مفتوح» من السيرفر بس (`shops_open_now`)، مش من عمود `shops.is_open`:
  // العمود مش عارف حاجة عن المواعيد، فكان بيعدّ محل قافل بمواعيده «مفتوح».
  const [openFlags, setOpenFlags] = useState<Map<string, boolean>>(new Map());
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      // نداء واحد بدل تلاتة متسلسلة (المحلات ← الحالة): نفس البيانات،
      // ونفس فلتر «المحلات المعتمدة اللي عندها منيو». المنيو نفسه مش محتاجينه
      // هنا فمش بنطلبه.
      (async () => {
        try {
          const feed = await homeFeed({ products: false });
          setShops(feed.shops);
          setOpenFlags(feed.open_now);
        } catch {
          setShops([]);
        } finally {
          setLoading(false);
        }
      })();
    }, []),
  );

  if (loading) return <Loading />;
  // بنستبعد المقفول المؤكد بس. محل حالته «مش عارفة» (نداء الحالة فشل) بيتعرض
  // بشارة «—» بدل ما الصفحة تفضل فاضية وتقول «مفيش عروض» وهي مش متأكدة.
  const open = shops.filter((shop) => openFlags.get(shop.id) !== false);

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
              {(() => {
                const badge = openBadge(openFlags.get(shop.id), t);
                return <Badge label={badge.label} tone={badge.tone} />;
              })()}
            </View>
          </Tap>
        ))
      )}
    </Screen>
  );
}
