import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, radius, space, type } from '../../src/design/tokens';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View
} from 'react-native';

import { LanguageSwitch } from '../../src/components/LanguageSwitch';
import { Btn } from '../../src/components/ui';
import { PasswordField, webNoOutline } from '../../src/components/PasswordField';
import { setMyRecoveryCode } from '../../src/lib/recovery';
import { claimDistributorCode, distributorNameByCode } from '../../src/lib/distributors';
import { useAuth } from '../../src/lib/auth';
import { readableAuthError } from '../../src/lib/errors';
import { useI18n } from '../../src/lib/i18n';
import { normalizePhone } from '../../src/lib/phone';
import { SIGNUP_ROLES, type SignupRole } from '../../src/lib/roles';
import { Text, TextInput } from '../../src/components/Text';

const ROLE_LABEL: Record<SignupRole, { title: 'roleCustomer' | 'roleShop' | 'roleCook' | 'roleHomeGoods' | 'roleCourier'; body: 'roleCustomerBody' | 'roleShopBody' | 'roleCookBody' | 'roleHomeGoodsBody' | 'roleCourierBody' }> = {
  customer: { title: 'roleCustomer', body: 'roleCustomerBody' },
  shop: { title: 'roleShop', body: 'roleShopBody' },
  cook: { title: 'roleCook', body: 'roleCookBody' },
  home_goods: { title: 'roleHomeGoods', body: 'roleHomeGoodsBody' },
  courier: { title: 'roleCourier', body: 'roleCourierBody' },
};

/**
 * مسودة التسجيل: الاسم والرقم والدور بس.
 *
 * كلمة المرور وكود الاسترجاع مش بيتحفظوا على الجهاز عن قصد — دول أسرار،
 * وتخزينهم على الموبايل أسوأ من إن الشخص يعيد كتابتهم. اللي بيضيع مع reload
 * هو الاسم والرقم والدور، وده اللي بنحفظه.
 */
const SIGNUP_DRAFT_KEY = 'zewoo.signup.draft';

type SignupDraft = { fullName?: string; phone?: string; role?: SignupRole | null };

export default function SignUp() {
  const insets = useSafeAreaInsets();
  const { signUp } = useAuth();
  const { t, text, row } = useI18n();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryCode2, setRecoveryCode2] = useState('');
  // مفيش دور افتراضي: كان بيبقى عميل لو الدوسة على الكارت ضاعت، والحساب
  // يطلع عميل من غير ما حد يختار.
  const [role, setRole] = useState<SignupRole | null>(null);
  const roleRef = useRef<SignupRole | null>(null);
  const [error, setError] = useState<string | null>(null);
  // الرقم مسجل: الرسالة لوحدها مش كفاية، لازم طريق للدخول بدل ما يحاول تاني.
  const [phoneTaken, setPhoneTaken] = useState(false);
  // سبب رفض الرقم، تحت الخانة نفسها: «حصلت مشكلة» مش بتقول للشخص يصلّح إيه.
  const [phoneError, setPhoneError] = useState<string | null>(null);

  /** بيقول السبب بالظبط، وبيرجع null لو الرقم شكله سليم. */
  function phoneProblem(raw: string): string | null {
    const digits = raw.replace(/[^0-9]/g, '');
    if (digits.length === 0) return t('needPhone');
    let d = digits;
    if (d.startsWith('0020')) d = d.slice(2);
    else if (d.startsWith('0')) d = `20${d.slice(1)}`;
    else if (!d.startsWith('20') && d.length === 10) d = `20${d}`;
    const national = d.startsWith('20') ? d.slice(2) : d;
    if (national.length < 10) return 'الرقم ناقص، اكتب ١١ رقم';
    if (national.length > 10) return 'الرقم فيه أرقام زيادة، اكتب ١١ رقم';
    if (!/^1[0125]/.test(national)) return 'الرقم لازم يبدأ بـ ٠١';
    return null;
  }
  const [notice, setNotice] = useState<string | null>(null);
  // «جيت عن طريق»: الكود بييجي من لينك الموزّع، وبيتقفل هنا — مش خانة يكتب
  // فيها الشخص. اللي معندوش كود بيدوس «معرفش حد» ويتسجل تحت زيو مباشرة.
  const params = useLocalSearchParams<{ code?: string }>();
  const [distributorCode, setDistributorCode] = useState('');
  const [distributorName, setDistributorName] = useState<string | null>(null);
  const [cameDirect, setCameDirect] = useState(false);
  // «خليها إجباري»: يا كود موزّع يا «معرفش حد». الخانة مش مفتوحة على طول —
  // بتفتح بس لو الشخص معندوش لينك، وبتتقفل أول ما الكود يتأكد.
  const [codeOpen, setCodeOpen] = useState(false);
  const [codeTyped, setCodeTyped] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  useEffect(() => {
    const raw = Array.isArray(params.code) ? params.code[0] : params.code;
    const code = (raw ?? '').trim().toUpperCase();
    if (!code || code === 'ZEWOO') return;
    setDistributorCode(code);
    let alive = true;
    distributorNameByCode(code)
      .then((name) => {
        if (alive) setDistributorName(name);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [params.code]);
  // الرجوع للمسودة بعد reload: الشاشة دي أول حاجة بيكتب فيها الشخص، وضياع
  // الاسم والرقم فيها بيخليه يبدأ من الصفر على شبكة ضعيفة.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(SIGNUP_DRAFT_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const draft = JSON.parse(raw) as SignupDraft;
        setFullName((prev) => prev || draft.fullName || '');
        setPhone((prev) => prev || draft.phone || '');
        setRole((prev) => prev ?? draft.role ?? null);
        if (draft.role && !roleRef.current) roleRef.current = draft.role;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!fullName && !phone && !role) return;
    const draft: SignupDraft = { fullName, phone, role };
    AsyncStorage.setItem(SIGNUP_DRAFT_KEY, JSON.stringify(draft)).catch(() => undefined);
  }, [fullName, phone, role]);
  const [busy, setBusy] = useState(false);
  // سطر تحت رسالة الرقم بيطممّن إن مفيش حساب اتعمل لما الإرسال نفسه يفشل.
  const [phoneNote, setPhoneNote] = useState<string | null>(null);

  const mismatch = confirm.length > 0 && confirm !== password;
  const recoveryOk = recoveryCode.trim().length >= 4 && recoveryCode2 === recoveryCode;
  // الرقم الغلط مش بيقفل الزرار: زرار مقفول من غير سبب هو أسوأ رد ممكن على
  // أول حاجة الشخص بيعملها في التطبيق. بنسيب الزرار شغّال والرسالة بتقول
  // الشكل الصح لما يدوس.
  const canSubmit =
    role !== null &&
    fullName.trim().length > 1 &&
    password.length >= 6 &&
    confirm === password &&
    recoveryOk &&
    (cameDirect || distributorCode.trim().length > 0) &&
    !busy;

  async function confirmCode() {
    const typed = codeTyped.trim().toUpperCase();
    if (!typed) {
      setCodeError('اكتب الكود اللي الموزّع بعتهولك.');
      return;
    }
    try {
      const found = await distributorNameByCode(typed);
      if (!found) {
        setCodeError('الكود ده مش معروف. راجعه مع الموزّع أو دوس «معرفش حد».');
        return;
      }
      setDistributorCode(typed);
      setDistributorName(found);
      setCodeOpen(false);
      setCodeError(null);
    } catch {
      setCodeError('مش عارفين نتأكد من الكود دلوقتي. جرّب تاني.');
    }
  }

  async function onSubmit() {
    // الرقم بيتفحص الأول وقبل أي حاجة: الزرار مش مقفول عليه، فلو سيبنا الفحص
    // جوه فرع «النموذج مش كامل» كان هيعدّي ويتبعت للسيرفر ويرجع «حصلت مشكلة».
    const problem = phoneProblem(phone);
    if (problem) {
      setPhoneError(problem);
      // رسالة الرقم مش بتورّث لينك «سجّل الدخول» من محاولة فاتت: اللينك ده
      // بيقول إن الرقم متسجل، وده كلام مش صح عن رقم ناقص.
      setPhoneTaken(false);
      setError(null);
      return;
    }
    // The button is disabled until the form is ready, and a dead button with no
    // reason is the worst thing to hand someone on their first screen.
    if (!canSubmit) {
      if (roleRef.current === null && role === null) setError(t('chooseRoleFirst'));
      else if (fullName.trim().length <= 1) setError(t('needFullName'));
      else if (password.length < 6) setError(t('needPassword'));
      else if (!recoveryOk) setError(t('recoveryCodeNeeded'));
      // «جيت عن طريق» شرط في canSubmit، وكان مفيش فرع بيقول كده — فالمستخدم
      // بيدوس الزرار ومفيش أي حاجة بتحصل ولا رسالة. دلوقتي بيقول له يختار.
      else if (!cameDirect && distributorCode.trim().length === 0)
        setError('اختار الأول: عندك كود موزّع، ولا معرفش حد');
      return;
    }
    setBusy(true);
    setError(null);
    setPhoneError(null);
    setPhoneNote(null);
    setPhoneTaken(false);
    setNotice(null);
    try {
      const chosen = roleRef.current ?? role;
      if (!chosen) {
        setError(t('chooseRoleFirst'));
        setBusy(false);
        return;
      }
      const result = await signUp({ phone, password, fullName, role: chosen });
      // الحساب اتعمل: المسودة مالهاش لزمة، ومش عايزين الاسم والرقم يقعدوا
      // على الجهاز بعد كده.
      AsyncStorage.removeItem(SIGNUP_DRAFT_KEY).catch(() => undefined);
      // الكود اللي جه بيه بيتثبت على حسابه بعد ما الحساب يتعمل. «معرفش حد»
      // معناها إنه بيتسجل تحت زيو، ومفيش أي كود بيتبعت.
      if (distributorCode && !cameDirect) {
        try {
          await claimDistributorCode(distributorCode);
        } catch {
          // ما نوقفش التسجيل عشان الكود: الحساب أهم، والأوبس بيقدر يظبطه.
        }
      }
      // The code he chose is what opens the account if he forgets the password.
      try {
        await setMyRecoveryCode(recoveryCode.trim());
      } catch {
        setNotice(t('recoveryCodeLater'));
      }
      if (result.needsEmailConfirmation) {
        setNotice(t('accountCreated'));
      }
      // Otherwise the root layout sends this person to their role screens.
    } catch (caught) {
      const message = readableAuthError(caught);
      const dropped = typeof navigator !== 'undefined' && navigator.onLine === false;
      // أي كلام عن الرقم بيتقال جنب الرقم، مصدره إيه: السيرفر، ولا الشبكة،
      // ولا الحد الأقصى للمحاولات. الجملة اللي عن خانة تانية (كلمة المرور،
      // الصلاحية) بتفضل في مكانها فوق الزرار.
      if (/مسجل بالفعل/.test(message)) {
        // رقم متسجل: الجملة اللي بيقراها بتقول له يعمل إيه، بدل رسالة السيرفر
        // اللي مابتعرفوش إن عنده حساب بالفعل.
        setPhoneTaken(true);
        setPhoneError('الرقم ده متسجل قبل كده، سجّل دخول');
        setError(null);
      } else if (dropped || /ما وصلش|مفيش اتصال/.test(message)) {
        // الإرسال نفسه ما وصلش: نفس الجملة تحت الرقم، ومعاها إن مفيش حساب اتعمل.
        setError(null);
        setPhoneError(message);
        setPhoneNote('مفيش حساب اتعمل، واللي كتبته زي ما هو.');
      } else if (/كلمة المرور|الصلاحية|ملف بالفعل/.test(message)) {
        setError(message);
      } else {
        setError(null);
        setPhoneError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.container, { paddingTop: insets.top + 20, paddingBottom: Math.max(24, insets.bottom + 16) }]} keyboardShouldPersistTaps="handled">
        <View style={[styles.top, row]}>
          <Text style={styles.brand}>زيو دليفري</Text>
          <LanguageSwitch />
        </View>
        <Text style={[styles.title, text]}>{t('signUp')}</Text>
        {role !== 'customer' ? (
          <View style={styles.stepBox}>
            <Text style={[styles.stepCount, text]}>{t('signupStepOf', { n: '1' })}</Text>
            <Text style={[styles.stepNote, text]}>{t('signupStepOneNote')}</Text>
          </View>
        ) : null}

        <View style={styles.referral}>
          <Text style={[styles.referralLabel, text]}>جيت عن طريق</Text>
          {cameDirect ? (
            <Text style={[styles.referralName, text]}>زيو مباشرة</Text>
          ) : distributorCode ? (
            <>
              <Text style={[styles.referralName, text]}>{distributorName ?? 'موزّع زيو'}</Text>
              <Text style={[styles.referralCode, text]}>كود {distributorCode} · مقفول</Text>
            </>
          ) : (
            <Text style={[styles.referralName, text]}>لسه محددتش</Text>
          )}

          {codeOpen && !distributorCode && !cameDirect ? (
            <>
              <TextInput
                value={codeTyped}
                onChangeText={(v) => {
                  setCodeTyped(v.toUpperCase());
                  if (codeError) setCodeError(null);
                }}
                placeholder="اكتب كود الموزّع"
                placeholderTextColor={color.placeholder}
                autoCapitalize="characters"
                style={[styles.input, text, webNoOutline, { marginTop: 6 }]}
              />
              <View style={styles.referralActions}>
                <TouchableOpacity onPress={confirmCode} style={styles.referralBtn}>
                  <Text style={styles.referralBtnText}>تأكيد الكود</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { setCodeOpen(false); setCodeError(null); }} style={styles.referralBtn}>
                  <Text style={styles.referralBtnText}>إلغاء</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : null}

          {codeError ? <Text style={[styles.error, text]}>{codeError}</Text> : null}

          <View style={styles.referralActions}>
            {!distributorCode && !cameDirect && !codeOpen ? (
              <TouchableOpacity onPress={() => setCodeOpen(true)} style={styles.referralBtn}>
                <Text style={styles.referralBtnText}>عندك كود من موزّع؟</Text>
              </TouchableOpacity>
            ) : null}
            {!cameDirect ? (
              <TouchableOpacity
                onPress={() => {
                  setCameDirect(true);
                  setDistributorCode('');
                  setDistributorName(null);
                  setCodeOpen(false);
                  setCodeError(null);
                }}
                style={styles.referralBtn}>
                <Text style={styles.referralBtnText}>معرفش حد</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => {
                  setCameDirect(false);
                  setCodeOpen(true);
                }}
                style={styles.referralBtn}>
                <Text style={styles.referralBtnText}>عندي كود</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, text]}>{t('fullName')}</Text>
          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder={t('fullNameHint')}
            placeholderTextColor={color.placeholder}
            autoComplete="name"
            textContentType="name"
            style={[styles.input, text, webNoOutline]}
          />
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, text]}>{t('phone')}</Text>
          <TextInput
            value={phone}
            onChangeText={(value) => {
              setPhone(value);
              if (phoneError) setPhoneError(null);
              if (phoneNote) setPhoneNote(null);
            }}
            placeholder={t('phoneHint')}
            placeholderTextColor={color.placeholder}
            autoComplete="tel"
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            style={[styles.input, text, webNoOutline]}
          />
          {phoneError ? <Text style={[styles.error, text]}>{phoneError}</Text> : null}
          {phoneNote ? <Text style={[styles.stepNote, text]}>{phoneNote}</Text> : null}
        </View>

        <PasswordField
          label={t('password')}
          value={password}
          onChangeText={setPassword}
          placeholder={t('passwordNewHint')}
          autoComplete="new-password"
          textContentType="newPassword"
        />

        <PasswordField
          label={t('confirmPassword')}
          value={confirm}
          onChangeText={setConfirm}
          placeholder={t('confirmHint')}
          autoComplete="new-password"
          textContentType="newPassword"
          invalid={mismatch}
        />
        {mismatch ? <Text style={[styles.error, text]}>{t('passwordsDiffer')}</Text> : null}

        <View style={styles.field}>
          <Text style={[styles.label, text]}>{t('recoveryCode')}</Text>
          <Text style={[styles.stepNote, text]}>{t('recoveryCodeWhy')}</Text>
          <TextInput
            value={recoveryCode}
            onChangeText={setRecoveryCode}
            placeholder={t('recoveryCodeHint')}
            placeholderTextColor={color.placeholder}
            autoCapitalize="none"
            style={[styles.input, text, webNoOutline]}
          />
        </View>
        <View style={styles.field}>
          <Text style={[styles.label, text]}>{t('recoveryCodeConfirm')}</Text>
          <TextInput
            value={recoveryCode2}
            onChangeText={setRecoveryCode2}
            placeholder={t('recoveryCodeHint')}
            placeholderTextColor={color.placeholder}
            autoCapitalize="none"
            style={[styles.input, text, webNoOutline]}
          />
        </View>
        {recoveryCode2.length > 0 && recoveryCode2 !== recoveryCode ? (
          <Text style={[styles.error, text]}>{t('recoveryCodeMismatch')}</Text>
        ) : null}

        <Text style={[styles.label, text]}>{t('iAmA')}</Text>
        <View style={styles.roles}>
          {SIGNUP_ROLES.map((id) => {
            const meta = ROLE_LABEL[id];
            const selected = role === id;
            return (
              <TouchableOpacity
                key={id}
                onPress={() => {
                  roleRef.current = id;
                  setRole(id);
                }}
                style={[styles.roleCard, selected && styles.roleCardSelected]}>
                <Text style={[styles.roleTitle, text, selected && styles.roleTitleSelected]}>
                  {t(meta.title)}
                </Text>
                <Text style={[styles.roleBody, text]}>{t(meta.body)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {busy ? (
          <Text style={[styles.notice, text]}>بنعمل الحساب… استنى ثانية، ما تقفلش الصفحة.</Text>
        ) : null}
        {error ? <Text style={[styles.error, text]}>{error}</Text> : null}
        {phoneTaken ? (
          <Link href="/sign-in" style={styles.link}>
            سجّل الدخول بالرقم ده
          </Link>
        ) : null}
        {notice ? <Text style={[styles.notice, text]}>{notice}</Text> : null}

        {/* زرار الكيت بدل زرار مكتوب بالإيد: نفس السطح والزاوية والاهتزاز زي أي
            زرار تاني في التطبيق. السلوك زي ما هو: بيقفل وقت الإرسال بس. */}
        <Btn label={busy ? t('creating') : t('signUp')} busy={busy} disabled={busy} onPress={onSubmit} />

        <View style={[styles.footer, row]}>
          <Text style={styles.footerText}>بالاستمرار إنت موافق على</Text>
          <Link href="/terms" style={styles.link}>
            الشروط والأحكام
          </Link>
          <Text style={styles.footerText}>و</Text>
          <Link href="/privacy" style={styles.link}>
            سياسة الخصوصية
          </Link>
        </View>

        <View style={[styles.footer, row]}>
          <Text style={styles.footerText}>{t('haveAccount')}</Text>
          <Link href="/sign-in" style={styles.link}>
            {t('signIn')}
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  // الشاشة دي كانت نظام بصري لوحدها: أبيض، حدود رمادية باردة، كارت اختيار
  // أزرق فاتح، وزرار بزاوية ١٢. دلوقتي هي نفس كيت باقي التطبيق — كريمي،
  // حدود line الدافية، وprimarySoft للمختار.
  flex: { flex: 1, backgroundColor: color.bg },
  container: { flexGrow: 1, padding: space.lg, paddingTop: 56, backgroundColor: color.bg },
  top: { alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 },
  brand: { ...type.display, color: color.ink },
  title: { ...type.h1, color: color.ink, marginBottom: 16 },
  stepBox: { marginBottom: 16, gap: 4 },
  stepCount: { ...type.small, fontWeight: '700', color: color.primary },
  stepNote: { ...type.small, color: color.ink2 },
  field: { marginBottom: 14, gap: 7 },
  label: { ...type.caption, color: color.muted, marginBottom: 6 },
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
  roles: { gap: 10, marginBottom: 8 },
  roleCard: {
    borderWidth: 1.5,
    borderColor: color.line,
    borderRadius: radius.md,
    padding: 14,
    gap: 2,
    backgroundColor: color.surface,
  },
  roleCardSelected: { borderColor: color.primary, backgroundColor: color.primarySoft },
  roleTitle: { ...type.h3, color: color.ink },
  roleTitleSelected: { color: color.primaryDark },
  roleBody: { ...type.small, color: color.ink2 },
  referral: {
    borderWidth: 1.5,
    borderColor: color.line,
    borderRadius: radius.md,
    padding: 14,
    gap: 4,
    marginBottom: 14,
    backgroundColor: color.surface,
  },
  referralLabel: { ...type.small, color: color.muted },
  referralName: { ...type.h3, color: color.ink },
  referralCode: { ...type.small, color: color.ink2 },
  referralActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 6 },
  referralBtn: { paddingVertical: 6 },
  referralBtnText: { ...type.small, color: color.primary, fontWeight: '700' },
  error: { ...type.small, color: color.danger, marginBottom: 8 },
  notice: { ...type.small, color: color.primary, marginBottom: 8 },
  footer: { gap: 6, marginTop: 20, justifyContent: 'center' },
  footerText: { ...type.body, color: color.ink2 },
  link: { ...type.body, color: color.primary, fontWeight: '600' },
});
