import { LegalPage } from '../../src/components/LegalPage';

/**
 * مصادر الصور — ذكر المؤلف والترخيص في مكان يوصل للمشاهد.
 *
 * ليه: صور الأصناف التجريبية جاية من ويكيميديا كومنز، وكلها CC BY أو CC BY-SA،
 * يعني شرط استخدامها ذكر المؤلف والترخيص والرابط. نقل الصورة على التخزين بتاعنا
 * مش بينقل الشرط، فالذكر هنا. الصور دي على المحلات التجريبية بس.
 */
export default function PhotoCreditsScreen() {
  return (
    <LegalPage
      title="مصادر الصور"
      updated="20 ديسمبر 2026"
      intro="صور الأصناف اللي بتظهر في المحلات التجريبية جاية من ويكيميديا كومنز. تحت كل صورة اسم مؤلفها وترخيصها ورابط صفحتها الأصلية."
      other={{ label: 'سياسة الخصوصية', href: '/privacy' }}
      sections={[
        {
          heading: "كشري",
          body: ["المؤلف: Dina Said"],
          points: ["الترخيص: CC BY-SA 4.0", "المصدر: https://commons.wikimedia.org/wiki/File:Egyptian_food_Koshary.jpg"],
        },
        {
          heading: "شكشوكة",
          body: ["المؤلف: Joe Mahoney"],
          points: ["الترخيص: CC BY 2.0", "المصدر: https://commons.wikimedia.org/wiki/File:Shakshuka1.jpg"],
        },
        {
          heading: "كفتة",
          body: ["المؤلف: Tarihi Sultanahmet Köftecisi"],
          points: ["الترخيص: CC BY-SA 3.0", "المصدر: https://commons.wikimedia.org/wiki/File:Sultanahmet_K%C3%B6ftesi.jpg"],
        },
        {
          heading: "مسقعة",
          body: ["المؤلف: Robert Kindermann aka RobertK"],
          points: ["الترخيص: CC BY-SA 2.5", "المصدر: https://commons.wikimedia.org/wiki/File:MussakasMeMelitsanesKePatates01.JPG"],
        },
        {
          heading: "محشي",
          body: ["المؤلف: Aseel zm"],
          points: ["الترخيص: CC BY-SA 4.0", "المصدر: https://commons.wikimedia.org/wiki/File:Mahshi_2.jpg"],
        },
        {
          heading: "عصير برتقال",
          body: ["المؤلف: No machine-readable author provided. Flunse assumed (based on copyright claims)."],
          points: ["الترخيص: CC BY-SA 3.0", "المصدر: https://commons.wikimedia.org/wiki/File:Orange_juice_without_any_fruits.jpg"],
        },
        {
          heading: "كبدة إسكندراني",
          body: ["المؤلف: Dalia fathallah"],
          points: ["الترخيص: CC BY-SA 4.0", "المصدر: https://commons.wikimedia.org/wiki/File:Kebda_Iskandarani(_Alexandria_Liver)_sandowichs.jpg"],
        },
        {
          heading: "شاي",
          body: ["المؤلف: Gaurav Dhwaj Khadka"],
          points: ["الترخيص: CC BY-SA 4.0", "المصدر: https://commons.wikimedia.org/wiki/File:Black_Tea_3.jpg"],
        },
        {
          heading: "شاورما",
          body: ["المؤلف: Dr. Chinchu C."],
          points: ["الترخيص: CC BY 4.0", "المصدر: https://commons.wikimedia.org/wiki/File:Chicken_Shawarma_(94298).jpg"],
        },
        {
          heading: "بيض",
          body: ["المؤلف: Horacio Cambeiro"],
          points: ["الترخيص: CC BY-SA 3.0", "المصدر: https://commons.wikimedia.org/wiki/File:Argentine-Style_French_Fries_and_Fried_Egg.jpg"],
        },
        {
          heading: "أرز بلبن",
          body: ["المؤلف: Wiki leylek"],
          points: ["الترخيص: CC BY 4.0", "المصدر: https://commons.wikimedia.org/wiki/File:Baked_Rice_Pudding_11.06.2025.jpg"],
        },
        {
          heading: "سلطة",
          body: ["المؤلف: Prayitno / Thank you for (12 millions +) view from Los Angeles, USA"],
          points: ["الترخيص: CC BY 2.0", "المصدر: https://commons.wikimedia.org/wiki/File:Fresh_Green_Salad_(13328172145).jpg"],
        }
      ]}
    />
  );
}
