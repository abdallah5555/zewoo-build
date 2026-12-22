import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { isKnownRefusal, readableDbError } from './messages';
import { supabase } from './supabase';

/** آخر الخطوات اللي الشخص عملها: بنبعتها مع التقرير عشان نعرف إيه اللي حصل قبله. */
const recentActions: string[] = [];

/** الشاشة اللي الشخص واقف عليها دلوقتي: التقرير من غيرها بيقول «إيه» ومش بيقول «فين». */
let currentScreen: string | null = null;

export function setCurrentScreen(path: string | null): void {
  if (path && path !== currentScreen) {
    currentScreen = path;
    noteAction(`screen: ${path}`);
  }
}

export function currentScreenPath(): string | null {
  return currentScreen;
}

export function noteAction(label: string): void {
  const stamp = new Date().toISOString().slice(11, 19);
  recentActions.push(`${stamp} ${label}`.slice(0, 160));
  if (recentActions.length > 12) recentActions.shift();
}

/**
 * مفيش أرقام موبايل ولا إيميلات ولا كلمات سر ولا توكنز تطلع من الجهاز.
 * بنستبدلها بعلامة، والتقرير يفضل مفيد من غير ما يفضح حد.
 */
export function scrub(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/(password|passcode|token|secret|otp)\s*[:=]\s*\S+/gi, '$1=[hidden]')
    .replace(/\+?\d[\d\s-]{8,14}\d/g, '[phone]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '[token]')
    .replace(/\s+/g, ' ')
    .trim();
}

/** نوع الرسالة: مشكلة، أو اقتراح. نفس الجدول، وعمود type بيفرّق. */
/**
 * اسم النظام في التقرير. على الويب `Platform.Version` = 0، فالسطر كان بيطلع
 * «web 0.0.0» — وده اللي خلى نبض الأخطاء يعرض نسخة 0.0.0 ويشكّك في كل رقم
 * تاني. النسخة مكانها عمود app_version، مش هنا.
 */
function osLabel(): string {
  if (Platform.OS === 'web') return 'web';
  const version = String(Platform.Version ?? '');
  return version ? `${Platform.OS} ${version}` : Platform.OS;
}

export type ReportType = 'problem' | 'suggestion' | 'refusal';

export type ErrorReportInput = {
  message: string;
  stack?: string | null;
  screen?: string | null;
  note?: string | null;
  source: 'auto' | 'user';
  type?: ReportType;
};

/** نفس الخطأ على نفس الشاشة ما يتبعتش مرتين في نفس الجلسة القصيرة. */
const sent = new Map<string, number>();

function fingerprint(message: string, screen: string | null): string {
  return `${screen ?? 'unknown'}|${message.slice(0, 120)}`;
}

/** آخر الاقتراحات زي ما السيرفر رجّعها، لعرضها في تبويب الأوبس. */
export type FeedbackRow = {
  id: string;
  created_at: string;
  profile_id: string | null;
  role: string | null;
  screen: string | null;
  note: string | null;
  app_version: string | null;
  runtime_version: string | null;
  type: ReportType | null;
};

export async function listFeedback(type: ReportType = 'suggestion', limit = 100): Promise<FeedbackRow[]> {
  const { data, error } = await supabase
    .from('app_errors')
    .select('id, created_at, profile_id, role, screen, note, app_version, runtime_version, type')
    .eq('type', type)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as FeedbackRow[];
}

/**
 * خطأ اتعاملنا معاه في الشاشة (زي «النت قطع» أو «ما قبلناش الطلب»).
 * من غير كده الحالات دي ما بتتبعتش أبداً، وهي بالظبط اللي بتحصل في الشارع.
 */
/**
 * رسالة من أي حاجة اترمت. أخطاء Supabase بتيجي كـobject عادي مش Error،
 * وString(obj) بترجع «[object Object]» — وده اللي كان بيوصل في تنبيهات
 * شاشة القائد كـ«captain | [object Object]» بدل سبب مفهوم.
 */
export function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string') return error || 'unknown';
  if (error && typeof error === 'object') {
    const bag = error as { message?: unknown; error?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    if (typeof bag.message === 'string' && bag.message) return bag.message;
    if (typeof bag.error === 'string' && bag.error) return bag.error;
    if (typeof bag.details === 'string' && bag.details) return bag.details;
    if (typeof bag.code === 'string' && bag.code) return bag.code;
    try {
      return JSON.stringify(error);
    } catch {
      return 'unknown';
    }
  }
  return String(error ?? 'unknown');
}

export function reportHandled(action: string, error: unknown): void {
  const message = errorText(error);
  noteAction(`failed: ${action}`);
  // الرفض المقصود مش عطل: ما بيدخلش جدول الأخطاء خالص (0251). بيزوّد عدّاد
  // يومي في refusal_counts — العدّاد بيفضل يوريك إن الرفض بيحصل بكام، من غير
  // ما يدفن الأخطاء الحقيقية في نفس الجدول.
  if (isKnownRefusal(message)) {
    supabase
      .rpc('count_refusal', { p_code: message.split(/\s+/)[0], p_screen: currentScreenPath() })
      .then(() => undefined, () => undefined);
    return;
  }
  reportError({
    message,
    stack: error instanceof Error ? error.stack ?? null : null,
    screen: currentScreenPath(),
    note: action,
    source: 'auto',
    type: 'problem',
  }).catch(() => undefined);
}

/**
 * سطر واحد بدل ما كل catch يكرر نفس الحاجتين: يبلّغ عن الخطأ، ويرجّع الجملة
 * اللي تتقال للناس. الرسالة نفسها ما بتتغيرش — اللي بيتغير إن الخطأ بقى
 * بيوصل لنا بالشاشة والفعل بدل ما يروح في الهوا.
 */
export function reported(action: string, error: unknown): string {
  reportHandled(action, error);
  return readableDbError(error instanceof Error ? error.message : String(error ?? ''));
}

/**
 * التقرير اللي ما وصلش بيفضل على الجهاز ويتبعت أول ما النت يرجع.
 * من غير الطابور ده، الحالة اللي بيحصل فيها الخطأ هي نفسها الحالة اللي
 * بتمنع التقرير إنه يوصل: النت قاطع. فالحالات دي كانت بتضيع بالظبط.
 */
const OUTBOX_KEY = 'errors.outbox.v1';
const OUTBOX_MAX = 20;

async function readOutbox(): Promise<Record<string, unknown>[]> {
  try {
    const raw = await AsyncStorage.getItem(OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
  } catch {
    return [];
  }
}

async function writeOutbox(rows: Record<string, unknown>[]): Promise<void> {
  try {
    await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(rows.slice(-OUTBOX_MAX)));
  } catch {
    // لو التخزين نفسه رفض، ما نكسرش الشاشة اللي بنبلّغ عنها.
  }
}

/** صف في الطابور: التقرير نفسه + كام مرة حاولنا نبعته. */
type Queued = { row: Record<string, unknown>; attempts: number };

/**
 * أكواد الداتابيز اللي معناها «الصف ده مش هينجح لو أعدناه» — قيد رفضه،
 * مش الشبكة قطعت. الصفوف دي لازم تتشال من الطابور، مش تفضل تتبعت للأبد:
 * الصف المرفوض بياكل بطارية وشبكة، وبيخبي عيوب حقيقية وسط ضجة.
 */
const PERMANENT_CODES = new Set(['23514', '23502', '22P02', '42703', '42501', '23503']);

/** أقصى عدد محاولات لأي صف في الطابور، حتى لو الخطأ شكله مؤقت. */
const OUTBOX_MAX_ATTEMPTS = 5;

function isPermanent(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && PERMANENT_CODES.has(code);
}

/** الطابور القديم كان بيخزن الصف نفسه؛ الجديد بيخزن {row, attempts}. */
function asQueued(item: Record<string, unknown>): Queued {
  const inner = (item as { row?: unknown }).row;
  if (inner && typeof inner === 'object') {
    const attempts = Number((item as { attempts?: unknown }).attempts ?? 0);
    return { row: inner as Record<string, unknown>, attempts: Number.isFinite(attempts) ? attempts : 0 };
  }
  return { row: item, attempts: 0 };
}

async function queueReport(row: Record<string, unknown>): Promise<void> {
  const rows = await readOutbox();
  rows.push({ row, attempts: 0 } as unknown as Record<string, unknown>);
  await writeOutbox(rows);
}

let flushing = false;

/** بيبعت اللي اتخزن وهو أوفلاين. بينده وقت فتح التطبيق وبعد أي تقرير نجح. */
export async function flushQueuedReports(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sentCount = 0;
  try {
    const rows = await readOutbox();
    if (rows.length === 0) return 0;
    const left: Record<string, unknown>[] = [];
    let dropped = 0;
    let droppedWhy = '';
    for (const item of rows) {
      const queued = asQueued(item);
      const { error } = await supabase.from('app_errors').insert(queued.row);
      if (!error) {
        sentCount += 1;
        continue;
      }
      const attempts = queued.attempts + 1;
      // قيد رفض الصف، أو خلصت المحاولات: يتشال من الطابور ويتسجل محليًا مرة واحدة.
      if (isPermanent(error) || attempts >= OUTBOX_MAX_ATTEMPTS) {
        dropped += 1;
        droppedWhy = (error as { message?: string }).message ?? 'unknown';
        continue;
      }
      left.push({ row: queued.row, attempts } as unknown as Record<string, unknown>);
    }
    await writeOutbox(left);
    if (dropped > 0) {
      console.warn('[errors] dropped', dropped, 'queued report(s) that cannot succeed:', droppedWhy);
      noteAction(`dropped ${dropped} queued report(s)`);
    }
  } catch {
    // نفس القاعدة: الطابور ما بيكسرش حاجة.
  } finally {
    flushing = false;
  }
  return sentCount;
}

export async function reportError(input: ErrorReportInput): Promise<boolean> {
  try {
    const message = scrub(input.message).slice(0, 500);
    const screen = input.screen ?? null;
    const key = fingerprint(message, screen);
    const last = sent.get(key) ?? 0;
    if (Date.now() - last < 10 * 60 * 1000) return false;
    sent.set(key, Date.now());

    const { data: auth } = await supabase.auth.getUser();
    const profileId = auth.user?.id ?? null;
    let role: string | null = null;
    if (profileId) {
      const { data } = await supabase.from('profiles').select('role').eq('id', profileId).maybeSingle();
      role = (data as { role?: string } | null)?.role ?? null;
    }

    // profile_id بيحطه السيرفر من الجلسة، ومفيش قراءة للمستخدم العادي فالـinsert من غير select.
    const row = {
      role,
      app_version:
        Constants.expoConfig?.version ??
        (Constants as unknown as { nativeAppVersion?: string }).nativeAppVersion ??
        null,
      runtime_version: (Constants.expoConfig as { runtimeVersion?: string } | null)?.runtimeVersion ?? null,
      screen,
      message,
      stack: scrub(input.stack).slice(0, 4000) || null,
      device_model: Device.modelName ?? null,
      os: osLabel(),
      online: typeof navigator === 'undefined' ? null : navigator.onLine,
      note: input.note ? scrub(input.note).slice(0, 1000) : null,
      // العمود json: بنبعت مصفوفة نصية، مش نص واحد.
      actions: recentActions.slice(-12),
      source: input.source,
      type: input.type ?? 'problem',
      fingerprint: key.slice(0, 200),
    };

    const { error } = await supabase.from('app_errors').insert(row);
    if (error) {
      // الصف نفسه مرفوض (قيد/صلاحية): مفيش فايدة من طابور، بيتسجل محليًا بس.
      if (isPermanent(error)) {
        console.warn('[errors] report rejected, not queued:', error.message);
        noteAction('report rejected by the server');
        return false;
      }
      // النت قاطع أو السيرفر ما ردّش: بنحفظه على الجهاز بدل ما يضيع.
      console.warn('[errors] report queued:', error.message);
      await queueReport(row);
      return false;
    }
    // النت رجع: بنبعت اللي كان مستني.
    flushQueuedReports().catch(() => undefined);
    // كراشليتكس على أندرويد بس، ولو مش متاح ما نكسرش حاجة.
    if (Platform.OS === 'android') {
      try {
        const mod = (await import('@react-native-firebase/crashlytics')) as unknown as {
          default?: () => { log?: (text: string) => void };
        };
        mod.default?.()?.log?.(`[${input.source}] ${screen ?? ''} ${message}`);
      } catch {
        // الموديول مش متاح في البيلد ده: التقرير اتحفظ في الداتابيز وده يكفي.
      }
    }
    return true;
  } catch (caught) {
    console.warn('[errors] reporter failed:', (caught as Error)?.message);
    return false;
  }
}

/**
 * عدد مرات تركيب شاشة البداية في التشغيلة الواحدة، مرة واحدة في التشغيلة.
 *
 * مش بلاغ مشكلة: النوع 'boot'، والtrigger اللي بيرحّل الأعطال بيشتغل على
 * 'problem' بس، فالسطر ده ما بيوصلش تنبيهات. ومش بيمر على منع التكرار (اللي
 * بيمنع نفس الرسالة ١٠ دقايق) عشان كل فتحة تتحسب لوحدها.
 */
export async function reportSplashBoot(mounts: number): Promise<boolean> {
  try {
    // getSession بيقرا من التخزين المحلي: مفيش طلب شبكة. getUser كانت بتعمل
    // طلب لكل فتحة (وكانت بتتنادى مرتين: عدّاد الفتح + القياس)، وده نداء
    // auth كامل في مسار البداية على الفاضي — الجلسة موجودة أو مش موجودة.
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session?.user?.id) return false;
    // ده قياس أداء، مش خطأ: مكانه `boot_metrics` مش `app_errors`. كان في جدول
    // الأخطاء فكان بيظهر في النبض كضجيج، والرقم نفسه هو اللي بنقيس بيه سرعة
    // البداية — فمش بنضيّعه، بننقله.
    const { error } = await supabase.from('boot_metrics').insert({
      app_version:
        Constants.expoConfig?.version ??
        (Constants as unknown as { nativeAppVersion?: string }).nativeAppVersion ??
        null,
      runtime_version: (Constants.expoConfig as { runtimeVersion?: string } | null)?.runtimeVersion ?? null,
      os: osLabel(),
      device_model: Device.modelName ?? null,
      kind: 'splash_mounts',
      value: mounts,
      note: 'boot counter',
    });
    return !error;
  } catch {
    // عدّاد الفتح ما بيكسرش فتح التطبيق أبداً.
    return false;
  }
}

/**
 * زمن البداية: من أول التحميل لحد ما التطبيق رِسم أول شاشة، بالملي ثانية.
 *
 * القياس من المتصفح (سحابي، لينك سريع) مش دليل على موبايل في مصر — عشان كده
 * الرقم بيتسجل من الجهاز نفسه: `value` = الملي ثانية، و`note` فيه FCP و DCL
 * لو المتصفح بيوفّرهم. مرة واحدة في الفتحة زي عدّاد الفتح، ومش بيكسر حاجة لو فشل.
 */
export async function reportBootTiming(ms: number, note?: string | null): Promise<boolean> {
  try {
    // نفس السبب: getSession محلي، من غير طلب شبكة في مسار البداية.
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session?.user?.id) return false;
    const { error } = await supabase.from('boot_metrics').insert({
      app_version:
        Constants.expoConfig?.version ??
        (Constants as unknown as { nativeAppVersion?: string }).nativeAppVersion ??
        null,
      runtime_version: (Constants.expoConfig as { runtimeVersion?: string } | null)?.runtimeVersion ?? null,
      os: osLabel(),
      device_model: Device.modelName ?? null,
      kind: 'boot_timing',
      value: Math.max(0, Math.round(ms)),
      note: note ?? null,
    });
    return !error;
  } catch {
    return false;
  }
}

/**
 * زمن فتح شاشة: من لحظة تغيير المسار لحد ما الشاشة الجديدة اتركبت.
 *
 * الرقم ده مش زمن الشبكة — ده كلفة تركيب الشاشة نفسها (رسم + أول قراية محلية).
 * بيتسجل مرة واحدة لكل مسار في الفتحة، عشان ما يبقى ضجيج.
 */
export async function reportScreenOpen(screen: string, ms: number, from?: string): Promise<boolean> {
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session?.user?.id) return false;
    const { error } = await supabase.from('boot_metrics').insert({
      app_version:
        Constants.expoConfig?.version ??
        (Constants as unknown as { nativeAppVersion?: string }).nativeAppVersion ??
        null,
      runtime_version: (Constants.expoConfig as { runtimeVersion?: string } | null)?.runtimeVersion ?? null,
      os: osLabel(),
      device_model: Device.modelName ?? null,
      kind: 'screen_open',
      value: Math.max(0, Math.round(ms)),
      // من فين لفين: رقم لوحده من غير الاتجاه بيبقى مضلّل (الانتقال من
      // صفحة الدخول للوحة بيضمّ رحلة تسجيل الدخول كلها).
      note: `${(from ?? '?').slice(0, 60)} → ${screen.slice(0, 60)}`,
    });
    return !error;
  } catch {
    return false;
  }
}

let installed = false;

/** معالج عام: أي خطأ JS أو promise مرفوض بيتسجل، والتطبيق بيكمل شغله. */
export function installErrorHandler(getScreen: () => string | null): void {
  if (installed) return;
  installed = true;

  const globalAny = globalThis as unknown as {
    ErrorUtils?: { getGlobalHandler?: () => (error: Error, isFatal?: boolean) => void; setGlobalHandler?: (fn: (error: Error, isFatal?: boolean) => void) => void };
    addEventListener?: (type: string, listener: (event: { reason?: unknown }) => void) => void;
  };

  const previous = globalAny.ErrorUtils?.getGlobalHandler?.();
  globalAny.ErrorUtils?.setGlobalHandler?.((error, isFatal) => {
    reportError({
      message: String(error?.message ?? error),
      stack: error?.stack ?? null,
      screen: getScreen(),
      note: isFatal ? 'fatal' : null,
      source: 'auto',
    });
    previous?.(error, isFatal);
  });

  if (Platform.OS === 'web' && globalAny.addEventListener) {
    // المتصفح ما عندوش ErrorUtils، فالخطأ العادي بييجي من حدث error مش من الرفض.
    (globalAny as unknown as { addEventListener: (type: string, listener: (event: { message?: string; error?: Error }) => void) => void })
      .addEventListener('error', (event) => {
        reportError({
          message: String(event?.message ?? event?.error?.message ?? 'window error'),
          stack: event?.error?.stack ?? null,
          screen: getScreen(),
          source: 'auto',
        });
      });
    globalAny.addEventListener('unhandledrejection', (event) => {
      const reason = (event?.reason ?? '') as { message?: string; stack?: string } | string;
      reportError({
        message: typeof reason === 'string' ? reason : String(reason?.message ?? reason),
        stack: typeof reason === 'string' ? null : reason?.stack ?? null,
        screen: getScreen(),
        source: 'auto',
      });
    });
  }
}
