/**
 * Biometric unlock, written so the current build never depends on it.
 *
 * The native module ships with the next install, not with an over-the-air
 * update. Every call here is guarded: on a build without the module, or on a
 * phone with no fingerprint or face enrolled, availability is false and the
 * screens fall back to the password with nothing broken.
 */
import { AppState, Platform } from 'react-native';
import { logPrompt } from './lockState';

type LocalAuth = {
  hasHardwareAsync: () => Promise<boolean>;
  isEnrolledAsync: () => Promise<boolean>;
  authenticateAsync: (options?: {
    promptMessage?: string;
    cancelLabel?: string;
    disableDeviceFallback?: boolean;
    requireConfirmation?: boolean;
  }) => Promise<{ success: boolean; error?: string }>;
};

let loaded: LocalAuth | null | undefined;

// نسخة تجربة للويب بس: بتتفعّل بمتغير وقت البناء ومش موجودة في أي نسخة منشورة.
// بتتصرف زي نافذة البصمة (بتخلص بعد لحظة وبتنجح) وبتعدّ كام مرة اتطلبت.
const fake: LocalAuth = {
  hasHardwareAsync: async () => true,
  isEnrolledAsync: async () => true,
  authenticateAsync: async (options) => {
    const w = globalThis as unknown as { __bioCalls?: number; __bioOpts?: unknown };
    w.__bioCalls = (w.__bioCalls ?? 0) + 1;
    w.__bioOpts = options;
    await new Promise((r) => setTimeout(r, 300));
    const ls = (globalThis as unknown as { localStorage?: Storage }).localStorage;
    // تجربة مكتوبة: fakeFail = "1:user_cancel,2:system_cancel" — رقم النافذة والنتيجة.
    const plan = (ls?.getItem('fakeFail') ?? '').split(',').filter(Boolean);
    const hit = plan.find((x) => x.startsWith(`${w.__bioCalls}:`));
    if (hit) return { success: false, error: hit.split(':')[1] };
    // تجربة الإلغاء: أول طلب بيفشل وبعده بينجح.
    if (w.__bioCalls === 1 && ls?.getItem('fakeCancel') === '1') return { success: false, error: 'user_cancel' };
    if (w.__bioCalls === 1 && ls?.getItem('fakeInterrupt') === '1') return { success: false, error: 'system_cancel' };
    return { success: true };
  },
};

function module(): LocalAuth | null {
  if (process.env.EXPO_PUBLIC_FAKE_BIOMETRIC === '1') return fake;
  if (loaded !== undefined) return loaded;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    loaded = require('expo-local-authentication') as LocalAuth;
  } catch {
    loaded = null;
  }
  return loaded;
}

export async function biometricsAvailable(): Promise<boolean> {
  const mod = module();
  if (!mod) return false;
  try {
    const hardware = await mod.hasHardwareAsync();
    if (!hardware) return false;
    return await mod.isEnrolledAsync();
  } catch {
    return false;
  }
}

export type BiometricAnswer = { ok: boolean; error?: string; interrupted: boolean };

/** نستنى التطبيق يبقى قدّام فعلاً: نافذة بتتفتح والنشاط مش في المقدمة بيلغيها النظام. */
async function waitUntilActive(): Promise<void> {
  if (Platform.OS === 'web' || AppState.currentState === 'active') return;
  await new Promise<void>((resolve) => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        sub.remove();
        resolve();
      }
    });
    setTimeout(() => {
      sub.remove();
      resolve();
    }, 4000);
  });
}

/** نافذة واحدة على مستوى التطبيق كله، مش على مستوى الشاشة. */
let running: Promise<BiometricAnswer> | null = null;

async function runAsk(promptMessage: string, source: string, cancelLabel: string): Promise<BiometricAnswer> {
  const mod = module();
  if (!mod) return { ok: false, error: 'no_module', interrupted: false };
  await waitUntilActive();
  // لو التطبيق خرج من المقدمة والنافذة مفتوحة، النظام بيرجّع فشل مش من الشخص.
  let interrupted = AppState.currentState !== 'active';
  const sub = AppState.addEventListener('change', (s) => {
    if (s !== 'active') interrupted = true;
  });
  const done = logPrompt(source);
  try {
    const result = (await mod.authenticateAsync({
      promptMessage,
      cancelLabel,
      // بصمة بس: لو النظام رجّع "البصمة مش متاحة" الموديول كان بيفتح نافذة تانية
      // لقفل الشاشة (PIN/نمط) على طول — وده اللي كان بيبان كأن البصمة جت مرتين.
      disableDeviceFallback: true,
      requireConfirmation: false,
    })) as { success: boolean; error?: string };
    done(result.success === true ? 'ok' : `fail:${result.error ?? '?'}`);
    return { ok: result.success === true, error: result.error, interrupted };
  } catch (e) {
    done(`throw:${String((e as Error)?.message ?? e).slice(0, 40)}`);
    return { ok: false, error: 'throw', interrupted };
  } finally {
    sub.remove();
  }
}

export function askForBiometricsDetailed(
  promptMessage: string,
  source = 'unknown',
  cancelLabel = 'إلغاء'
): Promise<BiometricAnswer> {
  if (running) {
    // فيه نافذة مفتوحة بالفعل: بنستنى نتيجتها بدل ما نفتح واحدة تانية.
    // لو النافذة دي كانت من نسخة من الشاشة اتشالت (النشاط اتعاد) ومش بترجع أبداً،
    // بنفكّها بعد ٢٠ ثانية عشان الشخص ما يفضلش مستني.
    const current = running;
    return new Promise<BiometricAnswer>((resolve) => {
      const timer = setTimeout(() => {
        if (running === current) running = null;
        resolve({ ok: false, error: 'stale', interrupted: true });
      }, 20000);
      current.then(
        (answer) => {
          clearTimeout(timer);
          resolve(answer);
        },
        () => {
          clearTimeout(timer);
          resolve({ ok: false, error: 'throw', interrupted: true });
        }
      );
    });
  }
  const p = runAsk(promptMessage, source, cancelLabel);
  running = p;
  p.finally(() => {
    if (running === p) running = null;
  });
  return p;
}

export async function askForBiometrics(promptMessage: string, source = 'unknown', cancelLabel?: string): Promise<boolean> {
  return (await askForBiometricsDetailed(promptMessage, source, cancelLabel)).ok;
}

export type BiometricStatus = 'ok' | 'no-module' | 'no-hardware' | 'not-enrolled';

/** Why the lock can or cannot be turned on, so the screen can say it instead of hiding. */
export async function biometricsStatus(): Promise<BiometricStatus> {
  const mod = module();
  if (!mod) return 'no-module';
  try {
    if (!(await mod.hasHardwareAsync())) return 'no-hardware';
    if (!(await mod.isEnrolledAsync())) return 'not-enrolled';
    return 'ok';
  } catch {
    return 'no-module';
  }
}
