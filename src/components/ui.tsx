/**
 * Shared UI kit. Every screen builds from these, so one change here changes the
 * whole app: colours, type scale, spacing, radii, press feedback and states.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useI18n } from '../lib/i18n';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type TextInputProps,
  type TextStyle,
  type ViewStyle
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ContactButton } from './ContactButton';
import { SideBar } from './SideBar';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Icon, type IconName } from './Icon';
import { color, press, radius, shadow, space, type as T } from '../design/tokens';
import { Text, TextInput } from './Text';

/** أسماء الألوان القديمة، مربوطة بالبالِت الجديد عشان الشاشات القديمة تفضل شغالة. */
export const c = {
  ink: color.ink,
  muted: color.muted,
  line: color.line,
  soft: color.bg,
  bg: color.surface,
  danger: color.danger,
  ok: color.success,
  warn: color.warn,
  chip: color.primarySoft,
  primary: color.primary,
};

/**
 * كل حاجة بتتضغط بتعدي من هنا: بتصغر ٣٪ وبتخفت شوية، فبتدي رد فعل حقيقي
 * تحت الصباع بدل ما تبقى مربع ساكت.
 */
export function Tap({
  onPress,
  onLongPress,
  disabled,
  children,
  style,
  scale = press.scale,
  hitSlop,
  accessibilityLabel,
}: {
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  children: ReactNode;
  style?: ViewStyle | ViewStyle[];
  scale?: number;
  hitSlop?: number;
  accessibilityLabel?: string;
}) {
  const value = useRef(new Animated.Value(1)).current;
  const to = (n: number) =>
    Animated.timing(value, {
      toValue: n,
      duration: press.duration,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={hitSlop}
      disabled={disabled}
      onPressIn={() => !disabled && to(scale)}
      onPressOut={() => to(1)}
      style={style}>
      {/* المقفول مابيتعتّمش هنا: السطح الرمادي في Btn هو اللي بيقول إنه مقفول،
          والتعتيم فوقه كان بيخلي الزرار الباهت أصلًا أبهت. الضغط بس هو اللي
          بيتصغّر. */}
      <Animated.View style={{ transform: [{ scale: value }] }}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

const TEST_ROLE_NAMES: Record<string, [string, string]> = {
  customer: ['عميل', 'Customer'],
  shop: ['محل', 'Shop'],
  courier: ['مندوب', 'Courier'],
  ops: ['إدارة', 'Ops'],
};

/**
 * شريط وضع التجربة: بيفضل باين في كل شاشة طول ما الحساب متبدّل لفئة،
 * عشان طلب تجربة ما يتلخبطش مع طلب حقيقي.
 */
function TestModeBar() {
  const { ar } = useI18n();
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    AsyncStorage.getItem('testmode.role.v1').then(setRole).catch(() => undefined);
  }, []);
  if (!role) return null;
  const name = TEST_ROLE_NAMES[role] ?? [role, role];
  return (
    <View style={{ backgroundColor: color.warnSoft, paddingVertical: 4, paddingHorizontal: 12 }}>
      <Text style={{ fontSize: 11, color: color.ink, textAlign: 'center' }}>
        {ar ? `وضع التجربة · ${name[0]}` : `Test mode · ${name[1]}`}
      </Text>
    </View>
  );
}

export function Screen({
  children,
  scroll = true,
  footer,
  header,
  bg,
  hideContact = false,
  onEndReached,
}: {
  children: ReactNode;
  scroll?: boolean;
  footer?: ReactNode;
  header?: ReactNode;
  bg?: string;
  /** شاشة عندها زرار تواصل واحد خاص بيها: تخفي «كلّمنا» العام. */
  hideContact?: boolean;
  /** بيتنادى لما المستخدم يقرب من آخر الصفحة — لتحميل دفعة زيادة وهو بينزل. */
  onEndReached?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={styles.scroll}
      onScroll={
        onEndReached
          ? (event) => {
              const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
              // ٣٠٠ بكسل قبل الآخر: الدفعة الجاية تبقى جاهزة قبل ما يوصله.
              if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 300) onEndReached();
            }
          : undefined
      }
      scrollEventThrottle={onEndReached ? 200 : undefined}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  ) : (
    <View style={styles.fill}>{children}</View>
  );
  return (
    <SafeAreaView style={[styles.screen, bg ? { backgroundColor: bg } : null]} edges={['top', 'left', 'right', 'bottom']}>
      {header}
      <TestModeBar />
      <View style={{ paddingHorizontal: 16, paddingTop: 6 }}>
        <SideBar />
      </View>
      {body}
      {hideContact ? null : (
        <View style={{ paddingHorizontal: 16, paddingBottom: Math.max(6, insets.bottom > 0 ? 0 : 6) }}>
          <ContactButton />
        </View>
      )}
      {footer ? <View style={[styles.footer, { paddingBottom: Math.max(space.md, insets.bottom) }]}>{footer}</View> : null}
    </SafeAreaView>
  );
}

/** شريط علوي موحّد: عنوان، سطر تحتيه، وزرار على الطرف. */
export function AppBar({
  title,
  subtitle,
  onBack,
  right,
}: {
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
}) {
  const { text } = useI18n();
  return (
    <View style={styles.appbar}>
      {onBack ? (
        <Tap onPress={onBack} style={styles.iconBtn} accessibilityLabel="رجوع">
          <Icon name="arrowLeft" size={22} color={color.ink} />
        </Tap>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        {title ? (
          <Text style={[styles.appbarTitle, text]} numberOfLines={1}>
            {title}
          </Text>
        ) : null}
        {subtitle ? (
          <Text style={[styles.appbarSub, text]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
}: {
  children: ReactNode;
  style?: ViewStyle | ViewStyle[];
  onPress?: () => void;
}) {
  if (onPress) {
    return (
      <Tap onPress={onPress} style={style}>
        <View style={styles.card}>{children}</View>
      </Tap>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

export function H1({ children, style }: { children: ReactNode; style?: TextStyle | TextStyle[] }) {
  const { text } = useI18n();
  return <Text style={[styles.h1, text, style]}>{children}</Text>;
}

export function H2({ children, style }: { children: ReactNode; style?: TextStyle | TextStyle[] }) {
  const { text } = useI18n();
  return <Text style={[styles.h2, text, style]}>{children}</Text>;
}

export function P({
  children,
  muted,
  style,
}: {
  children: ReactNode;
  muted?: boolean;
  style?: TextStyle | TextStyle[];
}) {
  const { text } = useI18n();
  return <Text style={[styles.p, text, muted && { color: color.muted }, style]}>{children}</Text>;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  const { text } = useI18n();
  return (
    <View style={styles.sectionRow}>
      <Text style={[styles.sectionTitle, text]}>{children}</Text>
      {action}
    </View>
  );
}

type Kind = 'primary' | 'secondary' | 'ghost' | 'soft' | 'danger' | 'ok';

export function Btn({
  label,
  onPress,
  kind = 'primary',
  disabled,
  busy,
  small,
  style,
  icon,
  full,
}: {
  label: string;
  onPress: () => void;
  kind?: Kind;
  disabled?: boolean;
  busy?: boolean;
  small?: boolean;
  style?: ViewStyle;
  icon?: IconName;
  full?: boolean;
}) {
  const palette: Record<Kind, { bg: string; fg: string; border: string; shadow: boolean }> = {
    primary: { bg: color.primary, fg: color.white, border: color.primary, shadow: true },
    secondary: { bg: color.surface, fg: color.ink, border: color.lineStrong, shadow: false },
    ghost: { bg: 'transparent', fg: color.primary, border: 'transparent', shadow: false },
    soft: { bg: color.primarySoft, fg: color.primaryDark, border: 'transparent', shadow: false },
    danger: { bg: color.surface, fg: color.danger, border: color.dangerSoft, shadow: false },
    ok: { bg: color.surface, fg: color.success, border: color.successSoft, shadow: false },
  };
  const blocked = disabled || busy;
  // المقفول مايبقاش شكل زرار باهت: سطح رمادي دافي ونص خفيف، من غير ظل ولا لون.
  const p = disabled
    ? { bg: color.line, fg: color.faint, border: color.line, shadow: false }
    : (palette[kind] ?? palette.primary);
  return (
    <Tap
      onPress={() => {
        // اهتزاز خفيف على كل زرار: إحساس إن الدوسة وصلت، وبيسكت لو الجهاز مش بيسمح.
        import('expo-haptics')
          .then((haptics) => haptics.impactAsync(haptics.ImpactFeedbackStyle.Light))
          .catch(() => {});
        onPress();
      }}
      disabled={blocked}
      accessibilityLabel={label}
      style={[full ? styles.btnFull : undefined, style] as ViewStyle[]}>
      <View
        style={[
          styles.btn,
          small && styles.btnSmall,
          { backgroundColor: p.bg, borderColor: p.border },
          p.shadow && shadow.card,
          blocked && styles.btnBlocked,
        ]}>
        {busy ? (
          <ActivityIndicator color={p.fg} />
        ) : (
          <View style={styles.btnInner}>
            {icon ? <Icon name={icon} size={small ? 16 : 19} color={p.fg} /> : null}
            <Text style={[styles.btnText, small && { fontSize: 14.5 }, { color: p.fg }]} numberOfLines={1}>
              {label}
            </Text>
          </View>
        )}
      </View>
    </Tap>
  );
}

/** صف فيه أيقونة في مربع ملوّن، عنوان، وسهم: الشكل اللي بيقول "ده بيتضغط". */
export function ListRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  chevron = true,
  tone = 'primary',
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  tone?: 'primary' | 'accent' | 'success' | 'warn' | 'danger' | 'neutral';
}) {
  const { text, row } = useI18n();
  const body = (
    <View style={[styles.listRow, row]}>
      {icon ? <IconTile name={icon} tone={tone} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.listTitle, text]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.listSub, text]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {chevron && onPress ? (
        <View style={{ transform: [{ rotate: '180deg' }] }}>
          <Icon name="chevron" size={18} color={color.faint} />
        </View>
      ) : null}
    </View>
  );
  if (!onPress) return body;
  return <Tap onPress={onPress}>{body}</Tap>;
}

export function IconTile({
  name,
  tone = 'primary',
  size = 42,
}: {
  name: IconName;
  tone?: 'primary' | 'accent' | 'success' | 'warn' | 'danger' | 'neutral';
  size?: number;
}) {
  const map = {
    primary: { bg: color.primarySoft, fg: color.primaryDark },
    accent: { bg: color.accentSoft, fg: color.warnInk },
    // «معنديش» مش رفض ومش خطر: رمادي بيقول الحقيقة بهدوء.
    muted: { bg: color.line, fg: color.muted },
    success: { bg: color.successSoft, fg: color.success },
    warn: { bg: color.warnSoft, fg: color.warn },
    danger: { bg: color.dangerSoft, fg: color.danger },
    neutral: { bg: color.bg, fg: color.ink2 },
  } as const;
  const t = map[tone];
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 3.2,
        backgroundColor: t.bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <Icon name={name} size={size * 0.58} color={t.fg} />
    </View>
  );
}

export function Row({
  label,
  value,
  strong,
  ltr,
}: {
  label: string;
  value: string;
  strong?: boolean;
  /** Set for identifiers: phone numbers, codes, coordinates, times. */
  ltr?: boolean;
}) {
  const { text, ltr: ltrStyle } = useI18n();
  const align = ltr ? ltrStyle : text;
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { textAlign: text.textAlign }]}>{label}</Text>
      <Text style={[styles.rowValue, align, strong && { fontWeight: '700' }]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  const { text } = useI18n();
  // نفس حالة التركيز اللي في PasswordField: على شاشة فيها الاتنين، خانة بتنوّر
  // والتانية لأ كانت بتقرا كأن واحدة منهم مش شغالة.
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 7 }}>
      <Text style={[styles.label, text]}>{label}</Text>
      <TextInput
        placeholderTextColor={color.faint}
        style={[styles.input, text, focused && { borderColor: color.primary }, style]}
        onFocus={(event) => {
          setFocused(true);
          props.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          props.onBlur?.(event);
        }}
        {...props}
      />
    </View>
  );
}

export function Badge({ label, tone = 'chip' }: { label: string; tone?: 'chip' | 'ok' | 'danger' | 'warn' | 'accent' | 'muted' }) {
  const map = {
    chip: { bg: color.primarySoft, fg: color.primaryDark },
    ok: { bg: color.successSoft, fg: color.success },
    danger: { bg: color.dangerSoft, fg: color.danger },
    warn: { bg: color.warnSoft, fg: color.warn },
    accent: { bg: color.accentSoft, fg: color.warnInk },
    // «معنديش» مش رفض ومش خطر: رمادي بيقول الحقيقة بهدوء.
    muted: { bg: color.line, fg: color.muted },
  } as const;
  const t = map[tone] ?? map.chip;
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      <Text style={[styles.badgeText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  return (
    <Tap onPress={onPress} scale={0.96}>
      <View style={[styles.chip, active ? styles.chipOn : null]}>
        <Text style={[styles.chipText, active ? { color: color.white } : null]}>{label}</Text>
      </View>
    </Tap>
  );
}

/** هيكل تحميل: صفوف رمادية بتنفس بدل سبينر في نص الشاشة. */
export function Skeleton({ width, height = 14, radius: r = 8 }: { width: number | `${number}%`; height?: number; radius?: number }) {
  const v = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={{ width, height, borderRadius: r, backgroundColor: color.line, opacity: v }} />;
}

export function Loading({ label }: { label?: string }) {
  // سكيلتون من غير كلمة بيبان كأن التطبيق واقف، فكل تحميل بيقول إنه بيعمل حاجة.
  const { t, text } = useI18n();
  const line = label ?? t('loadingGeneric');
  return (
    <View style={styles.skeletonWrap}>
      <View style={{ gap: 14 }}>
        <Skeleton width="55%" height={20} />
        <Skeleton width="85%" />
        <Skeleton width="70%" />
      </View>
      <View style={{ height: 18 }} />
      <View style={styles.skeletonCard}>
        <Skeleton width="40%" height={16} />
        <Skeleton width="90%" />
        <Skeleton width="60%" />
      </View>
      <View style={styles.skeletonCard}>
        <Skeleton width="35%" height={16} />
        <Skeleton width="80%" />
      </View>
      <Text style={[styles.skeletonLabel, text]}>{line}</Text>
    </View>
  );
}

export function Empty({
  title,
  body,
  icon = 'basket',
  action,
}: {
  title: string;
  body?: string;
  icon?: IconName;
  action?: ReactNode;
}) {
  const { text } = useI18n();
  return (
    <View style={styles.empty}>
      <View style={styles.emptyArt}>
        <View style={styles.emptyArtInner}>
          <Icon name={icon} size={34} color={color.primaryDark} />
        </View>
      </View>
      <Text style={[styles.emptyTitle, text]}>{title}</Text>
      {body ? <Text style={[styles.emptyBody, text]}>{body}</Text> : null}
      {action ? <View style={{ marginTop: 8 }}>{action}</View> : null}
    </View>
  );
}

export function Note({ children, tone = 'warn' }: { children: ReactNode; tone?: 'warn' | 'danger' | 'ok' }) {
  const map = {
    warn: { bg: color.warnSoft, fg: color.warn, icon: 'alert' as IconName },
    danger: { bg: color.dangerSoft, fg: color.danger, icon: 'alert' as IconName },
    ok: { bg: color.successSoft, fg: color.success, icon: 'check' as IconName },
  };
  const t = map[tone];
  return (
    <View style={[styles.note, { backgroundColor: t.bg }]}>
      <Icon name={t.icon} size={18} color={t.fg} />
      <Text style={{ color: t.fg, fontSize: 14, lineHeight: 21, flex: 1 }}>{children}</Text>
    </View>
  );
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: color.line, marginVertical: space.md }} />;
}

/** رقم كبير مع تسمية: بيستخدم في لوحة الإدارة وملخص السلة. */
export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'primary' | 'accent' }) {
  const { text } = useI18n();
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, tone === 'accent' && { color: color.accent }, text]}>{value}</Text>
      <Text style={[styles.statLabel, text]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  fill: { flex: 1 },
  scroll: { padding: space.lg, paddingBottom: space.xxxl, gap: space.md },
  footer: {
    padding: space.lg,
    paddingTop: space.md,
    borderTopWidth: 1,
    borderTopColor: color.line,
    backgroundColor: color.surface,
    gap: space.sm,
  },
  appbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  appbarTitle: { ...T.h1, color: color.ink },
  appbarSub: { ...T.small, color: color.muted },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
    borderWidth: 1,
    borderColor: color.line,
    ...shadow.card,
  },
  h1: { ...T.h1, color: color.ink },
  h2: { ...T.h2, color: color.ink },
  p: { ...T.body, color: color.ink2 },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space.sm,
  },
  sectionTitle: { ...T.h2, color: color.ink },
  btn: {
    borderRadius: radius.md,
    minHeight: 54,
    paddingHorizontal: space.xl,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  btnInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btnSmall: { minHeight: 44, paddingHorizontal: space.lg, borderRadius: radius.sm },
  btnText: { ...T.bodyStrong, fontSize: 16.5 },
  btnBlocked: { opacity: 1 },
  btnFull: { alignSelf: 'stretch' },
  listRow: {
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
  },
  listTitle: { ...T.h3, color: color.ink },
  listSub: { ...T.small, color: color.muted },
  row: { gap: 3 },
  rowLabel: { ...T.caption, color: color.muted, textTransform: 'uppercase' },
  rowValue: { ...T.body, color: color.ink },
  label: { ...T.caption, color: color.muted },
  input: {
    borderWidth: 1.5,
    borderColor: color.line,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    paddingVertical: 13,
    fontSize: 16,
    color: color.ink,
    backgroundColor: color.surface,
  },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, alignSelf: 'flex-start' },
  badgeText: { ...T.caption },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
  },
  chipOn: { backgroundColor: color.primary, borderColor: color.primary },
  chipText: { ...T.small, color: color.ink2, fontWeight: '600' },
  note: { borderRadius: radius.md, padding: space.md, flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  stat: { gap: 2 },
  statValue: { ...T.number, color: color.ink },
  statLabel: { ...T.small, color: color.muted },
  skeletonWrap: { padding: space.lg, gap: space.md },
  skeletonCard: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: 10,
    borderWidth: 1,
    borderColor: color.line,
  },
  skeletonLabel: { ...T.small, color: color.faint, textAlign: 'center', marginTop: space.md },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: 44, paddingHorizontal: space.xl },
  emptyArt: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  emptyArtInner: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: color.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { ...T.h2, color: color.ink, textAlign: 'center' },
  emptyBody: { ...T.body, color: color.muted, textAlign: 'center' },
});

/** سويتش واحد بيترسم بنفس الشكل في الحالتين، ومش بيتأثر باتجاه الصفحة. */
export function Toggle({
  value,
  onChange,
  disabled = false,
}: {
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={() => {
        if (!disabled) onChange(!value);
      }}
      style={{
        width: 52,
        height: 30,
        borderRadius: 15,
        backgroundColor: value ? color.primary : color.lineStrong,
        opacity: disabled ? 0.5 : 1,
        justifyContent: 'center',
      }}>
      <View
        style={{
          position: 'absolute',
          top: 3,
          left: value ? 25 : 3,
          width: 24,
          height: 24,
          borderRadius: 12,
          backgroundColor: color.white,
        }}
      />
    </Pressable>
  );
}
