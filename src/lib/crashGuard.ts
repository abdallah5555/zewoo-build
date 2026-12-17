/**
 * حارس الكراش: بيتحمّل قبل أي حاجة تانية، وبيمسك أي خطأ حتى اللي بيحصل قبل ما
 * React يتركب.
 *
 * ليه الملف ده موجود: كل بناءات الـAPK اللي فشلت الليلة كانت بتموت في
 * src/lib/env.ts وقت تحميل الوحدة، قبل ما الـlayout يشتغل وقبل ما أي معالج
 * أخطاء يتسجل. النتيجة: شاشة فتح وبعدها التطبيق بيقفل، ومفيش أي أثر في
 * الداتابيز. الحارس ده بيتسجل في أول سطر من app/_layout.tsx وبيشتغل في
 * index.js، يعني بيبقى موجود قبل env.ts.
 *
 * القاعدة: الملف ده مش بيستورد أي حاجة استيراد ثابت. لو استورد supabase أو
 * env، هيقع معاهم. كل حاجة تانية بتتحمّل جوّه try وقت الاستخدام.
 */

type CrashInput = {
  message: string;
  stack?: string | null;
  fatal?: boolean;
};

const URL_BASE = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
const ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

let installed = false;
let screen: string | null = null;
let installId: string | null = null;
let lastMessage = '';
let lastAt = 0;

/** الشاشة اللي الشخص واقف عليها. الشاشات بتناديها كل ما تتنقل. */
export function crashScreen(path: string | null): void {
  screen = path;
}

/** معرّف عشوائي للتثبيت، بيتخزن على الجهاز. مش بيوصف حد، بيحد التكرار بس. */
function randomId(): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  if (typeof g.crypto?.randomUUID === 'function') return g.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function getInstallId(): Promise<string | null> {
  if (installId) return installId;
  try {
    const mod = (await import('@react-native-async-storage/async-storage')) as unknown as {
      default: { getItem: (k: string) => Promise<string | null>; setItem: (k: string, v: string) => Promise<void> };
    };
    const store = mod.default;
    const saved = await store.getItem('crash.install.v1');
    if (saved) {
      installId = saved;
      return installId;
    }
    const made = randomId();
    await store.setItem('crash.install.v1', made);
    installId = made;
    return installId;
  } catch {
    return null;
  }
}

/** نفس قواعد التنقية بتاعة errorReport: مفيش أرقام ولا إيميلات ولا توكنز. */
export function crashScrub(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/(password|passcode|token|secret|otp)\s*[:=]\s*\S+/gi, '$1=[hidden]')
    .replace(/\+?\d[\d\s-]{8,14}\d/g, '[phone]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '[token]')
    .replace(/\s+/g, ' ')
    .trim();
}

async function deviceFacts(): Promise<Record<string, unknown>> {
  const facts: Record<string, unknown> = {
    online: typeof navigator === 'undefined' ? null : navigator.onLine,
  };
  try {
    const Constants = ((await import('expo-constants')) as unknown as { default: any }).default;
    facts.app_version = Constants?.expoConfig?.version ?? null;
    facts.runtime_version = Constants?.expoConfig?.runtimeVersion ?? null;
  } catch {
    // مش متاح: التقرير بيتبعت من غير النسخة.
  }
  try {
    const Device = (await import('expo-device')) as unknown as { modelName?: string | null };
    facts.device_model = Device?.modelName ?? null;
  } catch {
    // مفيش.
  }
  try {
    const RN = (await import('react-native')) as unknown as { Platform: { OS: string; Version: unknown } };
    facts.os = `${RN.Platform.OS} ${String(RN.Platform.Version)}`;
  } catch {
    // مفيش.
  }
  return facts;
}

/**
 * بيبعت التقرير على الدالة crash_report. مسارها بيقبل المفتاح العام، فبتشتغل
 * قبل تسجيل الدخول. لو النت قاطع، بترجع false وخلاص: الحارس ما بيكسرش التطبيق
 * عشان يبلّغ إن التطبيق وقع.
 */
export async function sendCrash(input: CrashInput): Promise<boolean> {
  const message = crashScrub(input.message).slice(0, 500);
  if (!message) return false;

  const now = Date.now();
  if (message === lastMessage && now - lastAt < 60000) return false;
  lastMessage = message;
  lastAt = now;

  if (!URL_BASE || !ANON_KEY) {
    console.warn('[crash] no env, cannot report:', message);
    return false;
  }

  const facts = await deviceFacts();
  const payload = {
    install_id: await getInstallId(),
    app_version: facts.app_version ?? null,
    runtime_version: facts.runtime_version ?? null,
    screen,
    message,
    stack: crashScrub(input.stack).slice(0, 4000) || null,
    os: facts.os ?? null,
    device_model: facts.device_model ?? null,
    online: facts.online ?? null,
    fatal: Boolean(input.fatal),
    fingerprint: `${screen ?? 'unknown'}|${message.slice(0, 120)}`,
  };

  try {
    const res = await fetch(`${URL_BASE}/rest/v1/rpc/crash_report`, {
      method: 'POST',
      headers: {
        apikey: ANON_KEY,
        Authorization: `Bearer ${ANON_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p: payload }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * نشر جديد بيغيّر الحزمة تحت مستخدم فاتح التطبيق: المتصفح بيطلب ملف مش موجود
 * أو موديول مش معرّف، والصفحة بتقع على شاشة ميتة. الإصلاح إعادة تحميل واحدة
 * بتجيب نسخة متسقة. واحدة بس: حزمة بايظة فعلاً لو دخلت في حلقة تحميل بتاكل
 * نت المستخدم وتخفي الخطأ، وده أسوأ من صفحة واقفة.
 */
const CHUNK_RELOAD_KEY = 'delivery.chunkreload.at';
const CHUNK_RELOAD_WINDOW_MS = 90_000;

function isChunkMismatch(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes('requiring unknown module') ||
    m.includes('loading chunk') ||
    m.includes('chunkloaderror') ||
    m.includes('failed to fetch dynamically imported module') ||
    m.includes('importing a module script failed') ||
    // ١٧ ديسمبر: النص اللي الـQA شافه فعلاً في الويب وقت النشر.
    m.includes('asyncrequireerror') ||
    (m.includes('loading module') && m.includes('failed'))
  );
}

/** بيرجّع true لو قررنا نعمل reload (وبيسجّل الوقت)، وfalse لو لسه جرّبنا قريب. */
function armReloadForChunk(message: string): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!isChunkMismatch(message)) return false;
  try {
    const storage = window.sessionStorage;
    const last = Number(storage.getItem(CHUNK_RELOAD_KEY) ?? 0);
    const now = Date.now();
    if (last && now - last < CHUNK_RELOAD_WINDOW_MS) return false;
    storage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  return true;
}

/** معالج عام: أي خطأ JS بيتسجل، والتطبيق بيكمل. بيتسجل مرة واحدة في التشغيلة. */
export function installCrashGuard(): void {
  if (installed) return;
  installed = true;

  const g = globalThis as unknown as {
    ErrorUtils?: {
      getGlobalHandler?: () => (error: unknown, isFatal?: boolean) => void;
      setGlobalHandler?: (fn: (error: unknown, isFatal?: boolean) => void) => void;
    };
    addEventListener?: (type: string, listener: (event: unknown) => void) => void;
  };

  const previous = g.ErrorUtils?.getGlobalHandler?.();
  g.ErrorUtils?.setGlobalHandler?.((error, isFatal) => {
    const e = error as { message?: string; stack?: string } | null;
    const message = String(e?.message ?? error);
    const reloading = armReloadForChunk(message);
    sendCrash({
      message,
      stack: e?.stack ?? null,
      fatal: Boolean(isFatal),
    })
      .catch(() => undefined)
      .finally(() => {
        // ٤٠٠ مللي عشان التقرير يلحق يطلع قبل ما الصفحة تعيد التحميل.
        if (reloading) setTimeout(() => window.location.reload(), 400);
      });
    try {
      previous?.(error, isFatal);
    } catch {
      // معالج قديم وقع: مش مهم، التقرير اتبعت.
    }
  });

  // المتصفح ما عندوش ErrorUtils، فالخطأ بييجي من حدث error.
  if (typeof g.addEventListener === 'function') {
    g.addEventListener('error', (event) => {
      const e = event as { message?: string; error?: { message?: string; stack?: string } };
      const message = String(e?.error?.message ?? e?.message ?? 'window error');
      const reloading = armReloadForChunk(message);
      sendCrash({
        message,
        stack: e?.error?.stack ?? null,
        fatal: true,
      })
        .catch(() => undefined)
        .finally(() => {
          if (reloading) setTimeout(() => window.location.reload(), 400);
        });
    });
    g.addEventListener('unhandledrejection', (event) => {
      const reason = (event as { reason?: unknown })?.reason;
      const r = reason as { message?: string; stack?: string } | string | null;
      sendCrash({
        message: typeof r === 'string' ? r : String(r?.message ?? 'unhandled rejection'),
        stack: typeof r === 'string' ? null : (r?.stack ?? null),
        fatal: false,
      }).catch(() => undefined);
    });
  }
}

// السطر اللي بيخلّي كل ده يحصل: بيتنفذ وقت تحميل الملف، قبل React وقبل أي شاشة.
installCrashGuard();
