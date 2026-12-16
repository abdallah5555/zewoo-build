import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Card, H1, IconTile, ListRow, P, Screen, SectionTitle, Tap } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { color, radius, space } from '../../src/design/tokens';
import { useI18n } from '../../src/lib/i18n';

/**
 * المنيو: كل خدمة وكل مكان في التطبيق من شاشة واحدة.
 *
 * قبل كده الرئيسية كانت بتعرض خدمتين بس («روح اطلبلي» و«وصلي»)، وأي حاجة
 * تانية كان لازم الشخص يعرف طريقها. الشاشة دي بتجمع الخدمات فوق والأقسام
 * تحت، وكل سطر بيروح على شاشة موجودة فعلاً — مفيش سطر بيفتح حاجة لسه ما
 * اتعملتش، لأن زرار مش بيعمل حاجة أسوأ من زرار مش موجود.
 */

type Service = {
  key: string;
  title: string;
  subtitle: string;
  icon: 'basket' | 'home' | 'scooter' | 'megaphone' | 'store' | 'user' | 'info' | 'orders';
  route: string;
  tone: 'primary' | 'accent' | 'success' | 'warn';
};

export default function Menu() {
  const router = useRouter();
  const { text } = useI18n();

  const services: Service[] = [
    {
      key: 'shops',
      title: 'اطلب من محل',
      subtitle: 'المحلات اللي حواليك، والأكل الجاهز',
      icon: 'basket',
      route: '/customer',
      tone: 'primary',
    },
    {
      key: 'go',
      title: 'روح اطلبلي',
      subtitle: 'من أي محل، حتى لو مش مسجل عندنا',
      icon: 'store',
      route: '/buy-for-me',
      tone: 'accent',
    },
    {
      key: 'parcel',
      title: 'وصلي',
      subtitle: 'ابعت حاجة من مكان لمكان',
      icon: 'scooter',
      route: '/parcel',
      tone: 'success',
    },
    {
      key: 'offers',
      title: 'العروض',
      subtitle: 'اللي عليه خصم دلوقتي',
      icon: 'megaphone',
      route: '/offers',
      tone: 'warn',
    },
  ];

  return (
    <Screen>
      <H1 style={text}>المنيو</H1>
      <P style={text}>كل حاجة في التطبيق، من هنا.</P>

      <SectionTitle>الخدمات</SectionTitle>
      <View style={styles.grid}>
        {services.map((service) => (
          <Tap key={service.key} onPress={() => router.push(service.route as never)} style={styles.tileWrap}>
            <View style={styles.tile}>
              <IconTile name={service.icon} tone={service.tone} size={46} />
              <Text style={[styles.tileTitle, text]} numberOfLines={1}>
                {service.title}
              </Text>
              <Text style={[styles.tileSub, text]} numberOfLines={2}>
                {service.subtitle}
              </Text>
            </View>
          </Tap>
        ))}
      </View>

      <SectionTitle>حسابك</SectionTitle>
      <Card>
        <ListRow icon="orders" title="أوردراتي" subtitle="كل أوردر عملته وحالته" onPress={() => router.push('/my-orders' as never)} />
        <ListRow icon="basket" title="السلة" subtitle="اللي مستني تأكيده" onPress={() => router.push('/basket' as never)} />
        <ListRow icon="user" title="حسابي" subtitle="العنوان، الرقم، والإعدادات" onPress={() => router.push('/profile' as never)} />
      </Card>

      <SectionTitle>كمان</SectionTitle>
      <Card>
        <ListRow icon="info" title="المساعدة" subtitle="أسئلة وأجوبة، وكلّم الإدارة" onPress={() => router.push('/help' as never)} />
        <ListRow icon="basket" title="ابقى مندوب" subtitle="سجّل في التوصيل معانا" onPress={() => router.push('/join-courier' as never)} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginBottom: space.sm },
  tileWrap: { width: '47%', flexGrow: 1 },
  tile: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.sm,
    minHeight: 132,
  },
  tileTitle: { fontSize: 16, fontWeight: '700', color: color.ink },
  tileSub: { fontSize: 12.5, color: color.muted, lineHeight: 18 },
});
