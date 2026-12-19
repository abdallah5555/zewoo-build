import { Image, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Btn, Card, H1, H2, P } from './ui';
import { Text } from './Text';
import { color, space } from '../design/tokens';

/**
 * صفحة التحميل: أول حاجة يشوفها اللي جاي من بوست فيسبوك ومش عارف التطبيق.
 * اللوجو اللي اتوافق عليه فوق، بعده اسم التطبيق بالعربي، بعده سطر واحد بيقول
 * بيعمل إيه، وبعده زرار واحد. مفيش GitHub ولا اسم ملف ولا نوع معمارية.
 *
 * الرابط في ثابت واحد تحت: ريبو عام فيه ملفات الإصدار بس، والأصل اسمه ثابت
 * «zewoo.apk» والـrelease دايماً latest — يعني الرابط بيخدم أحدث نسخة للأبد.
 */

// الرابط ده بيتحوّل (302) على ريبو الإصدارات وبيرجّع أحدث APK. متحطّهوش
// على دومين التطبيق نفسه: /apk هناك مسار جوّه الـSPA، مش ملف.
export const APK_URL: string = 'https://delivery-updates.pages.dev/apk';

// حجم آخر نسخة بالبايت (0.4.14 universal، مقاس من الملف المنشور نفسه).
// 0 معناها «مش معروف» — وساعتها السطر بيتشالش بدل ما يقول رقم غلط.
const APK_BYTES = 105099247;

function arabicSize(bytes: number): string | null {
  if (!bytes || bytes <= 0) return null;
  // ميجا بالنظام العشري (زي ما جيت هاب والتليفون بيقولوا)، مش ميبايت.
  const mb = bytes / 1000000;
  return `${Math.round(mb)} ميجا`;
}

function detectDevice(): 'android' | 'ios' | 'desktop' {
  if (Platform.OS === 'android') return 'android';
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS !== 'web') return 'android';
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  return 'desktop';
}

/** التطبيق نفسه على الويب: المحل والـops بيدخلوا من هنا. */
function openApp(): void {
  if (typeof window !== 'undefined') window.location.href = '/sign-in';
}

export default function DownloadPage() {
  const device = detectDevice();
  const size = arabicSize(APK_BYTES);
  const ready = APK_URL !== '';

  return (
    // مش بنستخدم Screen هنا عن قصد: Screen بيحط زرار «كلّمنا» في كل شاشة،
    // وده مدخل بلاغات فريق التشغيل. زائر جاي من فيسبوك بيدوس عليه يظهر عند
    // الأوبس كأنه خلل في التطبيق. الصفحة دي مالهاش بلاغات: اللي عنده مشكلة
    // بيكتب على صفحة الفيسبوك.
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <View style={styles.page}>
        <View style={styles.col}>
          <Image
            source={require('../../assets/brand/zewoo-lockup.png')}
            style={styles.lockup}
            resizeMode="contain"
          />
          <H1 style={styles.title}>زيو دليفري</H1>
          <P muted style={styles.lead}>
            اطلب أكل من أي محل في منطقتك، أو ابعت طرد — ومندوب يوصّله لك.
          </P>

          {device === 'android' ? (
            <Card>
              <H2>نزّل التطبيق</H2>
              {size ? <P muted>الحجم {size} — على نت الموبايل ممكن ياخد دقايق.</P> : null}
              {/* الحجم على الزرار نفسه: اللي داخل من نت ضعيف يعرف هو داخل على إيه. */}
              <Btn
                full
                label={size ? `حمّل التطبيق (${size})` : 'حمّل التطبيق'}
                onPress={() => {
                  if (!ready) return;
                  if (typeof window !== 'undefined') window.location.href = APK_URL;
                }}
                disabled={!ready}
              />
              {/* سطر واحد هادي تحت الزرار. ده بيحصل مع أي تطبيق مش من متجر
                  جوجل، ومش عايزين نخوّف الناس — عايزينهم يكمّلوا. */}
              <P muted style={styles.small}>
                التليفون ممكن يسألك توافق على التثبيت من مصدر غير معروف — ده بيحصل مع أي
                تطبيق مش من متجر جوجل.
              </P>
            </Card>
          ) : null}

          {device === 'ios' ? (
            <Card>
              <H2>ضيفه على شاشة الآيفون</H2>
              <P>مفيش ملف تتحمّله على الآيفون — التطبيق بيفتح من المتصفح وبيتثبّت كأيقونة:</P>
              <View style={styles.steps}>
                <P>١. افتح الموقع في سفاري (مش كروم).</P>
                <P>٢. اضغط زرار المشاركة — المربع اللي فيه سهم طالع من فوق.</P>
                <P>٣. اختار «إضافة إلى الشاشة الرئيسية».</P>
                <P>٤. اضغط «إضافة». الأيقونة هتظهر مع تطبيقاتك وتفتح زي أي تطبيق.</P>
              </View>
              <Btn full label="افتح التطبيق" onPress={openApp} />
            </Card>
          ) : null}

          {device === 'desktop' ? (
            <Card>
              <H2>التطبيق على التليفون</H2>
              <P muted>
                التطبيق بيتثبّت على التليفون. افتح الصفحة دي من موبايلك، وهتلاقي الزرار اللي
                يناسب جهازك: ملف تثبيت على أندرويد، وخطوات إضافة للشاشة الرئيسية على الآيفون.
              </P>
              {size ? <P muted>حجم نسخة أندرويد {size}.</P> : null}
              <Btn full label="افتح التطبيق على الويب" onPress={openApp} />
            </Card>
          ) : null}

          {!ready ? (
            <Text style={styles.pending}>التحميل لسه مش متاح — بنجهّز آخر نسخة.</Text>
          ) : null}

          <View style={styles.foot}>
            <Text onPress={openApp} style={styles.link}>
              عندك حساب؟ الدخول للتطبيق
            </Text>
            <Text style={styles.tiny}>زيو دليفري — توصيل داخل المنطقة</Text>
          </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = {
  screen: { flex: 1, backgroundColor: color.bg },
  scroll: { paddingHorizontal: 16 },
  page: { alignItems: 'center' as const, paddingTop: space.xxl, paddingBottom: space.xxl },
  col: { width: '100%' as const, maxWidth: 520, gap: space.lg },
  lockup: { width: 230, height: 130, alignSelf: 'center' as const },
  title: { textAlign: 'center' as const },
  lead: { textAlign: 'center' as const, fontSize: 16, lineHeight: 25 },
  steps: { gap: space.xs },
  small: { fontSize: 13, lineHeight: 20 },
  pending: { color: color.muted, fontSize: 13, textAlign: 'center' as const },
  foot: { alignItems: 'center' as const, gap: space.xs, paddingTop: space.sm },
  link: { color: color.primary, fontSize: 14, fontWeight: '700' as const },
  tiny: { color: color.faint, fontSize: 12 },
};
