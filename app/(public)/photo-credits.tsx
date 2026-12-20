import { Linking, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Btn, Card, H1, H2, P, Screen } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { color, space, type as T } from '../../src/design/tokens';
import { useI18n } from '../../src/lib/i18n';

/**
 * مصادر الصور — ذكر المؤلف والترخيص في مكان يوصل للمشاهد.
 *
 * ليه: صور الأصناف التجريبية جاية من ويكيميديا كومنز، وكلها CC BY أو CC BY-SA،
 * يعني شرط استخدامها ذكر المؤلف والترخيص والرابط. نقل الصورة على التخزين بتاعنا
 * مش بينقل الشرط، فالذكر هنا. الصور دي على المحلات التجريبية بس.
 *
 * الشكل: كل صورة في كارت، والمؤلف والترخيص والرابط كل واحد في سطر لوحده.
 * النص الإنجليزي (أسماء المؤلفين، أكواد الترخيص، الروابط) بيتكتب بـltr، وإلا
 * الحروف بتتقلب وسط سطر عربي. والرابط بيتلتف على أكتر من سطر وبيتدوس.
 */
type Credit = {
  item: string;
  /** المؤلف كما هو مكتوب في بيانات الحقوق. */
  author: string;
  /** سطر تاني للمؤلف لما الاسم نفسه مش مذكور. */
  authorNote?: string;
  license: string;
  url: string;
};

const CREDITS: Credit[] = [
  { item: 'كشري', author: 'Dina Said', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Egyptian_food_Koshary.jpg' },
  { item: 'شكشوكة', author: 'Joe Mahoney', license: 'CC BY 2.0', url: 'https://commons.wikimedia.org/wiki/File:Shakshuka1.jpg' },
  { item: 'كفتة', author: 'Tarihi Sultanahmet Köftecisi', license: 'CC BY-SA 3.0', url: 'https://commons.wikimedia.org/wiki/File:Sultanahmet_Köftesi.jpg' },
  { item: 'مسقعة', author: 'Robert Kindermann (RobertK)', license: 'CC BY-SA 2.5', url: 'https://commons.wikimedia.org/wiki/File:MussakasMeMelitsanesKePatates01.JPG' },
  { item: 'محشي', author: 'Aseel zm', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Mahshi_2.jpg' },
  {
    item: 'عصير برتقال',
    author: 'غير معروف',
    authorNote: 'حسب بيانات الحقوق: Flunse',
    license: 'CC BY-SA 3.0',
    url: 'https://commons.wikimedia.org/wiki/File:Orange_juice_without_any_fruits.jpg',
  },
  { item: 'كبدة إسكندراني', author: 'Dalia fathallah', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Kebda_Iskandarani(_Alexandria_Liver)_sandowichs.jpg' },
  { item: 'شاي', author: 'Gaurav Dhwaj Khadka', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Black_Tea_3.jpg' },
  { item: 'شاورما', author: 'Dr. Chinchu C.', license: 'CC BY 4.0', url: 'https://commons.wikimedia.org/wiki/File:Chicken_Shawarma_(94298).jpg' },
  { item: 'بيض', author: 'Horacio Cambeiro', license: 'CC BY-SA 3.0', url: 'https://commons.wikimedia.org/wiki/File:Argentine-Style_French_Fries_and_Fried_Egg.jpg' },
  { item: 'أرز بلبن', author: 'Wiki leylek', license: 'CC BY 4.0', url: 'https://commons.wikimedia.org/wiki/File:Baked_Rice_Pudding_11.06.2025.jpg' },
  { item: 'سلطة', author: 'Prayitno', license: 'CC BY 2.0', url: 'https://commons.wikimedia.org/wiki/File:Fresh_Green_Salad_(13328172145).jpg' },
];

export default function PhotoCreditsScreen() {
  const router = useRouter();
  const { text, ltr } = useI18n();
  const rtl = { textAlign: 'right' as const, writingDirection: 'rtl' as const };

  return (
    <Screen>
      <Btn label="رجوع" kind="ghost" small onPress={() => router.back()} />
      <H1 style={rtl}>مصادر الصور</H1>
      <Card>
        <P style={rtl}>
          صور الأصناف اللي بتظهر في المحلات التجريبية جاية من ويكيميديا كومنز. تحت كل صورة اسم مؤلفها وترخيصها
          ورابط صفحتها الأصلية.
        </P>
      </Card>

      {CREDITS.map((credit) => (
        <Card key={credit.item}>
          <H2 style={rtl}>{credit.item}</H2>

          <View style={{ gap: 2 }}>
            <Text style={[T.small, text, rtl, { color: color.muted }]}>المؤلف</Text>
            <Text style={[T.body, text, ltr]}>{credit.author}</Text>
            {credit.authorNote ? <Text style={[T.small, text, ltr, { color: color.muted }]}>{credit.authorNote}</Text> : null}
          </View>

          <View style={{ gap: 2 }}>
            <Text style={[T.small, text, rtl, { color: color.muted }]}>الترخيص</Text>
            <Text style={[T.body, text, ltr]}>{credit.license}</Text>
          </View>

          <View style={{ gap: 2 }}>
            <Text style={[T.small, text, rtl, { color: color.muted }]}>المصدر</Text>
            <Text
              style={[T.small, ltr, { color: color.primary, textDecorationLine: 'underline' }]}
              onPress={() => Linking.openURL(credit.url)}>
              {credit.url}
            </Text>
          </View>
        </Card>
      ))}

      <View style={{ height: space.lg }} />
    </Screen>
  );
}
