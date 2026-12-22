import { View } from 'react-native';
import { Text } from '../../components/Text';
import { Card, P, Tap } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { CardHead } from '../../components/ops/CardHead';
import { StatChip } from '../../components/ops/StatChip';
import { color } from '../../design/tokens';

/**
 * «اللي مستني منك» — أول حاجة على اللوحة: أربع أرقام وكل رقم بيفتح اللي وراه،
 * وشيب التجريبي.
 *
 * ليه بره `ops.tsx`: الكارت ده كان ٦٠ سطر جوه ملف ١٦٥٠ سطر، ومحتاجه الوحيد من
 * الشاشة أرقام وحالتين (الفوكس وإظهار التجريبي). المكوّن هنا **بلا حالة**:
 * بياخد القيم ويرجّع دوسات، فبيتختبر ويتقرأ لوحده.
 */
export type SummaryCardProps = {
  t: (key: any, vars?: Record<string, string>) => string;
  text: any;
  helpTotal: number;
  helpOnly: boolean;
  waitingDecision: number;
  ready: number;
  focus: string | null;
  onToggleFocus: (target: 'help' | 'apps' | 'ready' | 'deletions') => void;
  hiddenTest: number;
  showTest: boolean;
  onToggleTest: () => void;
  unverifiedCount: number;
  deletionsCount: number;
  onOpenNumbers: () => void;
  legend: boolean;
  onToggleLegend: () => void;
};

export function SummaryCard({
  t,
  text,
  helpTotal,
  helpOnly,
  waitingDecision,
  ready,
  focus,
  onToggleFocus,
  hiddenTest,
  showTest,
  onToggleTest,
  unverifiedCount,
  deletionsCount,
  onOpenNumbers,
  legend,
  onToggleLegend,
}: SummaryCardProps) {
  // أول حاجة على الشاشة هي اللي محتاجة قرار، مش خمس شرايح طلبات.
  // أربع أرقام، وكل رقم بيفتح اللي وراه.
  return (
    <>
      <Card>
        {/* الشرح كان سطرين في نص الكارت وبيقول نفس اسمين الشرايط، وواحد
            منهم غلط. مكانه تحت ⓘ، يتفتح لما حد يحب، والقاري بيلاقي الشغل الأول. */}
        <CardHead
          title="اللي مستني منك"
          infoLabel="الأرقام دي معناها إيه"
          onInfo={onToggleLegend}
        />
        <View style={styles.chips}>
          {/* الطلب المعلّم الأول: ده اللي بيوقف حد في الشارع دلوقتي. */}
          <StatChip
            label={t('needsHelp')}
            value={helpTotal}
            alert={helpTotal > 0}
            active={helpOnly}
            onPress={() => onToggleFocus('help')}
          />
          <StatChip
            label="مستني قرارك"
            value={waitingDecision}
            alert={waitingDecision > 0}
            active={focus === 'apps'}
            onPress={() => onToggleFocus('apps')}
          />
          <StatChip label={t('readyNoCourier')} value={ready} active={focus === 'ready'} onPress={() => onToggleFocus('ready')} />

      {/* الشريحة قعدة جوّه صف الشرايط نفسه. أول مرة حطّيتها في غلاف
          flexDirection: row جوّه الصف، الغلاف أخد عرض المحتوى وانهار على عمود
          حرف ورا حرف — الشيب لازم يبقى ابن الصف مباشرة عشان ياخد ٤٧٪ زي أخواته. */}
      {/* مش رقم KPI: ده مفتاح عرض. شكل شيب صغير بعين مفتوحة/مقفولة، عشان
          اللي بيبص يعرف إنه بيتدوس، وميتلخبطش مع الأرقام اللي جنبه. */}
      {hiddenTest > 0 ? (
        <Tap onPress={onToggleTest} style={styles.testChipSlot} accessibilityLabel="إظهار أو إخفاء طلبات التجربة">
          {/* `Tap` بيلفّ اللي جواه في Animated.View اتجاهه عمودي، فالصف لازم
              يتحط في View جوه، مش على ستايل الـTap. قبل كده الأيقونة والنص
              والرقم قعدوا فوق بعض في دايرة ٧٨ بكسل — لقطة ٢١ ديسمبر ٣٩٠. */}
          <View style={styles.testChip}>
            <Icon name={showTest ? 'eye' : 'eyeOff'} size={15} color={color.muted} />
            {/* سطر واحد كان بيقص عند ٣٢٠: الشريحة ٤٧٪ من الصف، والقلم والأيقونة
                والرقم بياكلوا العرض، فالنص كان بيفضل ٥١ بكسل من ٧٨ محتاجين.
                سطرين وflexShrink أنضف من قص الكلام (لقطة ٢٢ ديسمبر ٣٢٠). */}
            <Text style={styles.testChipText} numberOfLines={2}>{showTest ? 'التجريبي ظاهر' : 'التجريبي مخفي'}</Text>
            <Text style={styles.testChipValue}>{hiddenTest}</Text>
          </View>
        </Tap>
      ) : null}
          {/* أرقام لسه ما اتأكدتش: مش شرط على العميل (قراره ٧٣)، بس الإدارة
              لازم تشوفها. الدوسة بتودي لقايمة العملاء مفلترة على اللي لسه. */}
          <StatChip
            label="أرقام لسه"
            value={unverifiedCount}
            alert={unverifiedCount > 0}
            onPress={onOpenNumbers}
          />
          <StatChip
            label="طلبات حذف"
            value={deletionsCount}
            alert={deletionsCount > 0}
            active={focus === 'deletions'}
            onPress={() => onToggleFocus('deletions')}
          />
        </View>
        {legend ? (
          <P muted style={text}>
            {'مستني قرارك: حسابات محلات أو مناديب مستنية موافقة. محتاج تدخّل: طلب عليه علامة إنه اتأخر أو المحل سابه. جاهز ومفيش مندوب: طلب خلص من المحل ومحدش خده. طلبات حذف: ناس طالبة تقفل حسابها.'}
          </P>
        ) : null}
      </Card>
    </>
  );
}

const styles = {
  chips: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, marginBottom: 4 },
  // نفس مقاس الشرايط اللي جنبه (٤٧٪) عشان يقعد في نفس الشبكة بدل ما ينهار
  // على قد نصه ويبقى دايرة صغيرة وسط مستطيلات.
  testChipSlot: { flexBasis: '47%' as const },
  testChip: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: 10,
    paddingVertical: 12,
  },
  testChipText: { flexShrink: 1 as const, textAlign: 'center' as const, fontSize: 11.5, fontWeight: '700' as const, color: color.muted },
  testChipValue: { fontSize: 11.5, fontWeight: '800' as const, color: color.ink },
};
