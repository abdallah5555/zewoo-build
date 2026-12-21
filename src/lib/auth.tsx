import type { Session } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { legacyPhoneEmail, looksLikePhone, phoneLoginEmail } from './phone';
import { clearShortCache, shared } from './memo';
import { getRemember, setRemember } from './remember';
import type { RoleId, SignupRole } from './roles';
import { clearStoredBasket } from './basket';
import { supabase } from './supabase';
import { homeFeed } from './homeFeed';

export type Profile = {
  id: string;
  role: RoleId;
  full_name: string | null;
  phone: string | null;
  number_confirmed: boolean;
  also_customer: boolean;
  /** الموزّع اللي الشخص دخل بكوده — بيفتح لوحة الموزّع في الرئيسية. */
  distributor_id?: string | null;
};

export type SignUpInput = {
  phone: string;
  password: string;
  fullName: string;
  role: SignupRole;
};

/** الخطوة اللي التطبيق واقف عليها وقت الفتح، عشان الشاشة تقول السبب. */
export type BootState = { step: string; ms: number; error: string | null };

type AuthContextValue = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  boot: BootState;
  retryBoot: () => void;
  signIn: (identifier: string, password: string, remember?: boolean) => Promise<void>;
  signUp: (input: SignUpInput) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const PROFILE_COLUMNS = 'id, role, full_name, phone, number_confirmed, also_customer, distributor_id';

/**
 * مفيش خطوة في الفتح تفضل مستنية للأبد. أي نداء بياخد أكتر من كام ثانية
 * بنعتبره فشل ونقول للشخص فين وقف، بدل شاشة تحميل ما تخلصش.
 */
// ٦ ثواني كانت قصيرة على موبايل بشبكة بطيئة: أول قراءة بتحصل على اتصال
// بارد، وساعات بتاخد أكتر من كده، فالتطبيق كان بيقول «وقف» وهو شغال. ٢٠
// ثانية سقف مش بيوصلها إلا لو حاجة واقفة فعلاً.
const STEP_TIMEOUT_MS = 20000;

function withTimeout<T>(work: Promise<T>, step: string, ms = STEP_TIMEOUT_MS): Promise<T> {
  return Promise.race([
    work,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`بطيء أو مش بيرد: ${step}`)), ms)),
  ]);
}

/** اسم الخطوة من رسالة المهلة، عشان الشاشة تقول "واقف فين" بالعربي. */
function bootStepName(problem: unknown): string {
  const text = String((problem as Error)?.message ?? problem ?? '');
  const match = text.split('بطيء أو مش بيرد: ')[1];
  return match ? match.trim() : 'فتح الجلسة';
}


/**
 * أول قراءة في الفتح هي اللي بتدفع ثمن الاتصال بالسيرفر: لو الاتصال ده وقف،
 * الشاشة كلها تستنى. بنحط سقف ثانية ونص، ولو عدّى بنبعت نفس الطلب تاني على
 * اتصال جديد، وأول واحد يرجع هو اللي يكسب. الوقفة تبقى ثانية ونص بدل خمسة.
 */
async function firstReadWithRetry<T>(work: () => Promise<T>, limitMs = 1500): Promise<T> {
  const first = work();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('SLOW_FIRST_READ')), limitMs);
  });
  try {
    const value = await Promise.race([first, slow]);
    if (timer) clearTimeout(timer);
    return value;
  } catch {
    if (timer) clearTimeout(timer);
    const second = work();
    // الخاسر ما يبقاش خطأ غير متعامل معاه.
    first.catch(() => undefined);
    second.catch(() => undefined);
    return await Promise.race([second, first]);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [boot, setBoot] = useState<BootState>({ step: 'البداية', ms: 0, error: null });
  const [bootTry, setBootTry] = useState(0);
  // محاولات صامتة قبل ما نقول للشخص إن فيه مشكلة. كانت واحدة، وبقت تلاتة
  // (قرار main ٢١ ديسمبر): أول اتصال بارد بيتوقف كتير، وشاشة «النت قطع» على
  // أول فتح بتطفي التطبيق عند ناس النت عندها بطيء بس شغال.
  const autoRetries = useRef(0);
  const loadedFor = useRef<string | null>(null);

  const loadProfile = useCallback(async (userId: string): Promise<Profile | null> => {
    // نفس القراءة بتتطلب من مكانين في نفس اللحظة (فتح الجلسة وحدث الـ auth)،
    // وكل واحدة كانت رحلة شبكة كاملة لنفس الصف. بنشارك النداء وهو طاير.
    const next = await shared(`profile:${userId}`, () =>
      firstReadWithRetry(async () => {
        // البوابة والشاشة الرئيسية كانوا رحلتين متسلسلتين: البروفايل الأول،
        // وبعده بيانات الصفحة. النداء `home_feed` بقى بيرجّع البروفايل كمان،
        // فبنقراه من هناك وبنسيب الشاشة تاخد الباقي من نفس الرد (0390).
        // أي فشل هنا بيرجع للقراية القديمة — البوابة ما تتقفلش على حد.
        try {
          // البروفايل بس هو المطلوب هنا، مش المنيو. `products: false` بيقص
          // الرد من ٥٦ كيلوبايت لـ١٤، والنداء ده بيحصل على كل فتح صفحة.
          const feed = await homeFeed({ products: false });
          if (feed.profile && feed.profile.id === userId) return feed.profile as unknown as Profile;
        } catch {
          // بيكمّل على القراية العادية تحت.
        }
        const { data, error } = await supabase
          .from('profiles')
          .select(PROFILE_COLUMNS)
          .eq('id', userId)
          .maybeSingle();
        if (error) throw error;
        return (data as Profile | null) ?? null;
      }),
    );
    loadedFor.current = userId;
    setProfile(next);
    return next;
  }, []);

  useEffect(() => {
    let active = true;
    const started = Date.now();

    // كل خطوة بتتسجل باسمها وبوقتها، عشان لو الفتح وقف نعرف فين بالظبط.
    const step = (name: string) => setBoot({ step: name, ms: Date.now() - started, error: null });

    (async () => {
      try {
        // قراءة الإعدادات وفتح الجلسة الاتنين قراية محلية من التخزين، ومش
        // متعتمدين على بعض: بنعملهم مع بعض بدل واحد ورا التاني.
        step('قراءة الإعدادات');
        const [remember, sessionRead] = await Promise.all([
          withTimeout(getRemember(), 'قراءة الإعدادات', 3000),
          withTimeout(supabase.auth.getSession(), 'فتح الجلسة').catch(() => null),
        ]);
        if (!active) return;

        // "Keep me signed in" is off: the stored session goes away at launch, so the
        // person starts again from the password screen.
        if (!remember) {
          await withTimeout(supabase.auth.signOut({ scope: 'local' }), 'تسجيل الخروج القديم', 4000).catch(() => undefined);
          if (!active) return;
        }

        step('فتح الجلسة');
        // لو قراءة الجلسة فشلت في التوازي، بنحاول لوحدها مرة (نفس السلوك القديم).
        const read = sessionRead ?? (await withTimeout(supabase.auth.getSession(), 'فتح الجلسة'));
        if (!active) return;
        const session = read.data.session;
        setSession(session);

        if (session) {
          step('قراءة بيانات الحساب');
          try {
            await withTimeout(loadProfile(session.user.id), 'قراءة بيانات الحساب');
          } catch (problem) {
            // البروفايل بيتقرا تاني مع أول حدث من الـ auth، والشاشات بتوري الخطأ.
            if (active) setBoot({ step: 'قراءة بيانات الحساب', ms: Date.now() - started, error: String((problem as Error)?.message ?? problem) });
          }
        }

        if (!active) return;
        autoRetries.current = 0;
        setBoot({ step: 'خلص', ms: Date.now() - started, error: null });
        setLoading(false);
      } catch (problem) {
        if (!active) return;
        // محاولة تانية لوحدها قبل ما نقول للشخص إن فيه مشكلة: أغلب الوقفات
        // أول اتصال بارد. الشاشة بتفضل «بنفتح التطبيق…» في الوقت ده.
        if (autoRetries.current < 3) {
          autoRetries.current += 1;
          setTimeout(() => {
            if (active) setBootTry((n) => n + 1);
          }, 1200);
          return;
        }
        setBoot({ step: bootStepName(problem), ms: Date.now() - started, error: String((problem as Error)?.message ?? problem) });
        setLoading(false);
      }
    })();

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      // حساب جديد أو خروج: ذاكرة الشاشة القصيرة ما تفضلش شايلة بيانات حساب قبله.
      clearShortCache();
      setSession(nextSession);
      if (nextSession) {
        // نفس الحساب اللي لسه اتقري في الفتح: مفيش داعي لقراءة تانية خالص.
        if (loadedFor.current === nextSession.user.id) return;
        loadProfile(nextSession.user.id).catch(() => setProfile(null));
      } else {
        setProfile(null);
      }
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadProfile, bootTry]);

  const retryBoot = useCallback(() => {
    setLoading(true);
    setBoot({ step: 'البداية', ms: 0, error: null });
    setBootTry((n) => n + 1);
  }, []);

  const signIn = useCallback(async (identifier: string, password: string, remember = true) => {
    await setRemember(remember);
    const value = identifier.trim();
    // A phone number is the identifier; an e-mail is the bridge for accounts
    // that were created before phones became the way in.
    const email = looksLikePhone(value) ? phoneLoginEmail(value) : value;
    if (!email) throw new Error('PHONE_INVALID');
    let { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error && looksLikePhone(value)) {
      // الحسابات اللي اتزرعت قبل ما التليفون يبقى باب الدخول اتخزنت بالإيميل
      // القديم. بنجرب نفس الرقم بالشكل القديم قبل ما نقول الباسورد غلط.
      const legacy = legacyPhoneEmail(value);
      if (legacy && legacy !== email) {
        const retry = await supabase.auth.signInWithPassword({ email: legacy, password });
        if (!retry.error) {
          data = retry.data;
          error = null;
        }
      }
    }
    if (error) throw error;
    if (data.user) {
      await loadProfile(data.user.id);
    }
  }, [loadProfile]);

  const signUp = useCallback(
    async ({ phone, password, fullName, role }: SignUpInput) => {
      const email = phoneLoginEmail(phone);
      if (!email) throw new Error('PHONE_INVALID');
      // حساب جديد على جهاز كان فيه سلة حد تاني: السلة والعنوان بيتشالوا قبل
      // ما الحساب يتعمل، عشان الجديد ما يبدأش بعنوان مش بتاعه.
      await clearStoredBasket();

      const { data: free, error: freeError } = await supabase.rpc('phone_available', {
        p_phone: phone,
      });
      if (freeError) throw freeError;
      if (free === false) throw new Error('PHONE_TAKEN');

      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { role, full_name: fullName.trim() } },
      });
      if (error) throw error;

      if (!data.session) {
        // The project requires email confirmation, so there is no session to write the profile with.
        return { needsEmailConfirmation: true };
      }

      const { error: profileError } = await supabase.rpc('create_my_profile', {
        p_role: role,
        p_full_name: fullName.trim(),
      });
      if (profileError && !profileError.message.includes('PROFILE_EXISTS')) {
        throw profileError;
      }

      const { error: phoneError } = await supabase.rpc('set_my_phone', { p_phone: phone });
      if (phoneError) throw phoneError;

      await loadProfile(data.session.user.id);
      return { needsEmailConfirmation: false };
    },
    [loadProfile],
  );

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    // الخروج بيمسح السلة والعنوان من الجهاز: مش معقول اللي داخل بعده يشوف
    // عنوان اللي خرج، ولا يقدر يطلب عليه.
    await clearStoredBasket();
    setProfile(null);
  }, []);

  // بعد تبديل الفئة البروفايل في الذاكرة لازم يتقرا تاني، وإلا الشاشات تفضل فاكرة الدور القديم.
  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getUser();
    const id = data.user?.id;
    if (id) await loadProfile(id);
  }, [loadProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({ session, profile, loading, boot, retryBoot, signIn, signUp, signOut, refreshProfile }),
    [session, profile, loading, boot, retryBoot, signIn, signUp, signOut, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return context;
}
