import { useCallback, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell } from '../../../src/components/admin/AdminShell';
import { Badge, Note, Tap } from '../../../src/components/ui';
import { Icon, type IconName } from '../../../src/components/Icon';
import { Text } from '../../../src/components/Text';
import { appVersionLabel } from '../../../src/lib/appVersion';
import { color, radius, shadow, space } from '../../../src/design/tokens';
import { readableDbError } from '../../../src/lib/messages';
import { opsBoard } from '../../../src/lib/ops';

/**
 * الصفحة الرئيسية للإدارة — الشكل اللي عبدالله وافق عليه (١٧ ديسمبر، «تمام»).
 * الترتيب ثابت ومقصود: ٣ أرقام، ٣ أزرار كبيرة، وبعدهم المجموعات. مفيش «المزيد»:
 * كل شاشة ليها مكان ظاهر في مجموعة، وأي حاجة جديدة بتتضاف لمجموعة مش بتتخبّى.
 */

type TileProps = { icon: IconName; title: string; sub: string; href: string };
type GridTileProps = TileProps & { cardW: number };

function Tile({ icon, title, sub, href, cardW }: GridTileProps) {
  return (
    <Tap onPress={() => router.push(href as never)}>
      <View style={[styles.tile, { width: cardW }]}>
        <View style={styles.tileTop}>
          <View style={styles.tileIcon}>
            <Icon name={icon} size={16} color={color.primaryDark} />
          </View>
          <Icon name="chevron" size={14} color={color.faint} />
        </View>
        <Text style={styles.tileTitle}>{title}</Text>
        <Text style={styles.tileSub}>{sub}</Text>
      </View>
    </Tap>
  );
}

function BigButton({ icon, title, sub, href, primary }: TileProps & { primary?: boolean }) {
  return (
    <Tap onPress={() => router.push(href as never)}>
      <View style={[styles.big, primary ? styles.bigPrimary : null]}>
        <View style={[styles.bigIcon, primary ? styles.bigIconPrimary : null]}>
          <Icon name={icon} size={22} color={primary ? color.white : color.primaryDark} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.bigTitle, primary ? { color: color.white } : null]}>{title}</Text>
          <Text style={[styles.bigSub, primary ? { color: 'rgba(255,255,255,0.85)' } : null]}>{sub}</Text>
        </View>
        <Icon name="chevron" size={16} color={primary ? color.white : color.faint} />
      </View>
    </Tap>
  );
}

function Number({ value, label, tone }: { value: number; label: string; tone?: 'alert' }) {
  return (
    <View style={styles.numberCard}>
      <Text style={[styles.number, tone === 'alert' ? { color: color.danger } : null]}>{value}</Text>
      <Text style={styles.numberLabel}>{label}</Text>
    </View>
  );
}

export default function AdminHome() {
  const { width: winW } = useWindowDimensions();
  // عرض الكارت بيتحسب من عرض الشاشة: النسبة المئوية جوه صف مش بتتقسم صح
  // على الويب، فالكروت كانت بتفيض بره الشاشة على ٣٩٠.
  const halfW = Math.max(140, Math.floor((winW - 42) / 2));
  const [counts, setCounts] = useState<{ delivered: number; onRoad: number; needsHelp: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const board = await opsBoard();
      setCounts({
        delivered: board?.counts?.delivered_today ?? 0,
        onRoad: (board?.on_the_road ?? []).length,
        needsHelp: board?.counts?.needs_help ?? 0,
      });
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <AdminShell
      title="الإدارة"
      actions={<Badge label={`نسخة ${appVersionLabel()}`} tone="chip" />}>
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={styles.numbers}>
        <Number value={counts?.delivered ?? 0} label="اتسلم النهاردة" />
        <Number value={counts?.onRoad ?? 0} label="في الطريق" />
        <Number value={counts?.needsHelp ?? 0} label="محتاج تدخل" tone="alert" />
      </View>

      <BigButton
        primary
        icon="grid"
        title="لوحة التشغيل"
        sub="الطلبات الحية، اللي محتاج تدخل، ودفع الكاش"
        href="/ops"
      />
      <BigButton icon="wallet" title="الفلوس" sub="المستحق للمحلات والمناديب، والمرتجعات" href="/admin/money" />
      <BigButton icon="orders" title="الطلبات" sub="كل الطلبات بالبحث والفلترة" href="/admin/orders" />

      <Text style={styles.groupTitle}>الفلوس</Text>
      <View style={styles.grid}>
      <Tile cardW={halfW} icon="user" title="ديون العملاء" sub="اللي مردوش بعد الكاش، وبيتحصل على طلبين" href="/admin/debts" />
      <Tile cardW={halfW} icon="wallet" title="طلبات الدفع بالتحويل" sub="التحويلات اللي محتاجة تأكيد" href="/admin/money" />
      </View>
      <View style={styles.grid}>
      <Tile cardW={halfW} icon="clock" title="اشتراك المحلات" sub="السعر والفاتورة الشهرية" href="/admin/subscriptions" />
      <View style={{ width: halfW }} />
      </View>

      <Text style={styles.groupTitle}>التشغيل</Text>
      <View style={styles.grid}>
      <Tile cardW={halfW} icon="pin" title="المناطق والمواعيد" sub="السقف النقدي ومواعيد التشغيل" href="/admin/zones" />
      <Tile cardW={halfW} icon="scooter" title="الأساطيل" sub="كباتن ومندوبيهم ونسبهم" href="/admin/fleets" />
      </View>
      <View style={styles.grid}>
      <Tile cardW={halfW} icon="megaphone" title="الإعلانات" sub="مساحات الإعلان والمميزين" href="/admin/ads" />
      <Tile cardW={halfW} icon="user" title="طلبات مناديب" sub="ناس طلبت تشتغل مندوب" href="/admin/courier-applications" />
      </View>

      <Text style={styles.groupTitle}>الناس</Text>
      <View style={styles.grid}>
      <Tile cardW={halfW} icon="sparkle" title="الفريق" sub="كل شغلة، مين عليها، وحالتها" href="/admin/team" />
      <Tile cardW={halfW} icon="info" title="الأرشيف" sub="كل ملف وصلك، بالبحث والفلترة والتحميل" href="/admin/archive" />
      <Tile cardW={halfW} icon="user" title="العملاء" sub="طلباتهم ومبيعاتهم" href="/admin/customers" />
      <Tile cardW={halfW} icon="sparkle" title="التقييمات" sub="المندوبين والمحلات والعملاء" href="/admin/ratings" />
      </View>
      <View style={styles.grid}>
      <Tile cardW={halfW} icon="store" title="المحلات" sub="الموافقات والحالة" href="/admin/shops" />
      <Tile cardW={halfW} icon="clock" title="قائمة الانتظار" sub="أرقام عايزة التطبيق" href="/admin/waitlist" />
      </View>
      <View style={styles.grid}>
      <Tile cardW={halfW} icon="user" title="الموزّعين" sub="الكود والناس والمستحق" href="/admin/distributors" />
      <View style={{ width: halfW }} />
      </View>

      <Text style={styles.groupTitle}>التقارير والتواصل</Text>
      <View style={styles.grid}>
      <Tile cardW={halfW} icon="chart" title="التقارير" sub="الطلبات والمبيعات يوم بيوم" href="/admin/reports" />
      <Tile cardW={halfW} icon="bell" title="واتساب" sub="رسايل العملاء والمحلات" href="/admin/whatsapp" />
      </View>
      <View style={styles.grid}>
      <Tile cardW={halfW} icon="sparkle" title="آراء العملاء" sub="اللي بيتقال بعد التسليم" href="/admin/feedback" />
      <View style={{ width: halfW }} />
      </View>
    </AdminShell>
  );
}

const styles = {
  numbers: { flexDirection: 'row' as const, gap: 10 },
  numberCard: {
    flex: 1,
    alignItems: 'center' as const,
    gap: 2,
    paddingVertical: 12,
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    ...shadow.card,
  },
  number: { fontSize: 24, fontWeight: '800' as const, color: color.ink },
  numberLabel: { fontSize: 11.5, fontWeight: '700' as const, color: color.muted },
  big: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.md,
    padding: 14,
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    ...shadow.card,
  },
  bigPrimary: { backgroundColor: color.primary, borderColor: color.primary },
  bigIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: color.primarySoft,
  },
  bigIconPrimary: { backgroundColor: 'rgba(255,255,255,0.18)' },
  bigTitle: { fontSize: 15.5, fontWeight: '800' as const, color: color.ink },
  bigSub: { fontSize: 11.5, fontWeight: '600' as const, color: color.muted },
  groupTitle: { fontSize: 13.5, fontWeight: '800' as const, color: color.ink, marginTop: 6 },
  grid: { flexDirection: 'row' as const, gap: 10, alignSelf: 'stretch' as const },
  tile: {
    gap: 4,
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
  },
  tileTop: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const },
  tileTitle: { fontSize: 14.5, fontWeight: '800' as const, color: color.ink },
  tileSub: { fontSize: 11.5, fontWeight: '600' as const, color: color.muted },
  tileIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: color.primarySoft,
  },
};
