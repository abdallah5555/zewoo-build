/**
 * Design tokens: one place for every colour, size, radius and shadow in the app.
 * Nothing in a screen should hardcode a hex value; it comes from here.
 */

export const color = {
  // brand
  primary: '#BE3B29',
  primaryDark: '#8F2617',
  primarySoft: '#F6DDD5',
  accent: '#C9A24D',
  accentSoft: '#F7EEDC',

  // ink
  ink: '#14263D',
  ink2: '#3B4A5E',
  muted: '#6D7686',
  faint: '#9CA3AF',

  // surfaces
  bg: '#FAF8F6',
  surface: '#FFFFFF',
  surfaceAlt: '#FDFBFA',
  line: '#EDE5E0',
  lineStrong: '#DED3CC',

  // states
  success: '#157F5B',
  successSoft: '#E4F3ED',
  warn: '#B07A16',
  warnSoft: '#FBF0DA',
  danger: '#8F2617',
  dangerSoft: '#F9E4E0',

  white: '#FFFFFF',
  overlay: 'rgba(20,38,61,0.45)',

  // ناقصين كانوا مكتوبين hex في الشاشات (٥٢ مكان). الأسماء بتقول الوظيفة مش اللون.
  placeholder: '#98A1AE',
  lineCool: '#DCE2EA',
  warnInk: '#7E5F1C',
  infoSoft: '#E6F2F7',
  onDarkSoft: '#E8EDF3',
  onDarkMuted: '#C8D2DE',
  mapAccent: '#0B7C86',
  mapBg: '#E8EEF3',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

export const radius = { sm: 10, md: 14, lg: 18, xl: 24, pill: 999 };

export const type = {
  display: { fontSize: 30, lineHeight: 40, fontWeight: '800' as const },
  h1: { fontSize: 23, lineHeight: 32, fontWeight: '800' as const },
  h2: { fontSize: 18, lineHeight: 26, fontWeight: '700' as const },
  h3: { fontSize: 16, lineHeight: 23, fontWeight: '700' as const },
  body: { fontSize: 15, lineHeight: 23, fontWeight: '400' as const },
  bodyStrong: { fontSize: 15, lineHeight: 23, fontWeight: '600' as const },
  small: { fontSize: 13, lineHeight: 19, fontWeight: '500' as const },
  caption: { fontSize: 11.5, lineHeight: 16, fontWeight: '600' as const, letterSpacing: 0.4 },
  number: { fontSize: 20, lineHeight: 26, fontWeight: '800' as const },
};

export const shadow = {
  card: {
    shadowColor: '#0F1720',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  float: {
    shadowColor: '#0F1720',
    shadowOpacity: 0.14,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
};

/** ضغطة: كل حاجة بتتضغط بتصغر شوية وبتخفت، وده اللي بيخليها تبان زرار حقيقي. */
export const press = { scale: 0.97, opacity: 0.92, duration: 110 };

/**
 * قاعدة ألوان الفلوس — واحدة لكل الأدوار الأربعة:
 *   ink   : رقم عادي، أو مجموع مش مستحق ولا مدفوع (إجمالي الطلب، فلوس المحل).
 *   warn  : فلوس لسه مستحقة أو معلّقة (مستحق للمندوب ما اتصرفش، كاش في إيد المندوب).
 *   success: فلوس اتأكدت أو اتقبضت (أرباح الطلب للمندوب، تم التسليم والتحصيل).
 *   danger: ممنوع تستخدم للفلوس. الأحمر في النظام ده معناه فعل خطر أو فشل، مش رقم.
 * أي رقم فلوس في أي شاشة لازم ياخد واحد من التلاتة دول، وممنوع لون رابع.
 */
export const money = {
  neutral: color.ink,
  owed: color.warn,
  earned: color.success,
} as const;
