import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View
} from 'react-native';

import { LanguageSwitch } from '../../src/components/LanguageSwitch';
import { readableDbError } from '../../src/lib/messages';
import { Logo } from '../../src/components/Logo';
import { hoursLine, publicZone, type PublicZone } from '../../src/lib/zone';
import { PasswordField, webNoOutline } from '../../src/components/PasswordField';
import { useAuth } from '../../src/lib/auth';
import { lockState } from '../../src/lib/lockState';
import { askForBiometrics, biometricsAvailable } from '../../src/lib/biometrics';
import { normalizePhone } from '../../src/lib/phone';
import { setBiometricLock } from '../../src/lib/remember';
import { checkRecoveryCode, resetPasswordWithCode } from '../../src/lib/recovery';
import { readableAuthError } from '../../src/lib/errors';
import { useI18n } from '../../src/lib/i18n';
import { color, radius, shadow, type as T } from '../../src/design/tokens';
import { Text, TextInput } from '../../src/components/Text';

export default function SignIn() {
  const insets = useSafeAreaInsets();
  const { signIn } = useAuth();
  const { t, text, row } = useI18n();
  const [identifier, setIdentifier] = useState('');
  const [byEmail, setByEmail] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(true);
  const [biometricLock, setBiometricLockWanted] = useState(false);
  const [canUseBiometrics, setCanUseBiometrics] = useState(false);
  const [showReset, setShowReset] = useState(false);
  // خطوة الاسترجاع: 'code' = الرقم والكود بس، 'password' = بعد ما الكود اتأكد.
  const [resetStep, setResetStep] = useState<'code' | 'password'>('code');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPassword2, setNewPassword2] = useState('');
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [zone, setZone] = useState<PublicZone | null>(null);

  // Dormant on a build that does not carry the native module yet.
  useEffect(() => {
    let alive = true;
    publicZone()
      .then((found) => {
        if (alive) setZone(found);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    biometricsAvailable()
      .then((ok) => {
        if (active) setCanUseBiometrics(ok);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const canSubmit =
    (byEmail ? identifier.includes('@') : normalizePhone(identifier) !== null) &&
    password.length > 0 &&
    !busy;

  async function onSubmit() {
    if (busy) return;
    // الزرار مش مقفول: لو البيانات ناقصة بيقول إيه الناقص، بدل ما يسكت.
    if (byEmail ? !identifier.includes('@') : normalizePhone(identifier) === null) {
      setError(byEmail ? 'اكتب الإيميل الأول' : 'اكتب رقم موبايل صح الأول (٠١…)');
      return;
    }
    if (password.length === 0) {
      setError('اكتب كلمة المرور');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // القفل بيتفعّل بس لو التليفون طلب البصمة ونجحت.
      const lockOn = canUseBiometrics && biometricLock ? await askForBiometrics(t('biometricPrompt'), 'sign-in', t('cancel')) : false;
      await setBiometricLock(lockOn);
      // لسه ثبّت إنه هو بالبصمة، فمفيش داعي يتقفل عليه تاني في نفس التشغيلة.
      if (lockOn) lockState.settled = true;
      await signIn(identifier, password, remember);
      // The root layout takes over and sends this person to their role screens.
    } catch (caught) {
      setError(readableAuthError(caught));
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
          <Logo size={46} />
          <LanguageSwitch />
        </View>
        {zone ? (
          <Text style={[styles.zoneLine, text]}>
            {hoursLine(zone.opens_at, zone.closes_at)}
          </Text>
        ) : null}
        <Text style={[styles.title, text]}>{showReset ? t('resetTitle') : t('signIn')}</Text>

        <View style={styles.field}>
          <Text style={[styles.label, text]}>{byEmail && !showReset ? t('email') : t('phone')}</Text>
          <TextInput
            value={identifier}
            onChangeText={setIdentifier}
            editable={!(showReset && resetStep === 'password')}
            placeholder={byEmail && !showReset ? t('emailHint') : t('phoneHint')}
            placeholderTextColor={color.placeholder}
            autoCapitalize="none"
            autoComplete={byEmail && !showReset ? 'email' : 'tel'}
            keyboardType={byEmail && !showReset ? 'email-address' : 'phone-pad'}
            textContentType={byEmail && !showReset ? 'emailAddress' : 'telephoneNumber'}
            style={[styles.input, text, webNoOutline, showReset && resetStep === 'password' && { opacity: 0.6 }]}
          />
        </View>

        {!showReset ? (
          <>
            <PasswordField
              label={t('password')}
              value={password}
              onChangeText={setPassword}
              placeholder={t('passwordHint')}
              onSubmitEditing={onSubmit}
            />

            <TouchableOpacity
              style={[styles.checkRow, row]}
              onPress={() => setRemember((v) => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: remember }}>
              <View style={[styles.box, remember && styles.boxOn]}>{remember ? <Text style={styles.tick}>✓</Text> : null}</View>
              <View style={styles.checkText}>
                <Text style={[styles.checkLabel, text]}>{t('keepSignedIn')}</Text>
                <Text style={[styles.checkNote, text]}>{t('keepSignedInNote')}</Text>
              </View>
            </TouchableOpacity>

            {canUseBiometrics ? (
              <TouchableOpacity
                style={[styles.checkRow, row]}
                onPress={() => setBiometricLockWanted((v) => !v)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: biometricLock }}>
                <View style={[styles.box, biometricLock && styles.boxOn]}>
                  {biometricLock ? <Text style={styles.tick}>✓</Text> : null}
                </View>
                <View style={styles.checkText}>
                  <Text style={[styles.checkLabel, text]}>{t('biometricLock')}</Text>
                  <Text style={[styles.checkNote, text]}>{t('biometricNote')}</Text>
                </View>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              onPress={() => {
                setShowReset(true);
                setResetStep('code');
                setRecoveryCode('');
                setNewPassword('');
                setNewPassword2('');
                setByEmail(false);
                if (identifier.includes('@')) setIdentifier('');
                setError(null);
                setResetNotice(null);
              }}>
              <Text style={[styles.forgot, text]}>{t('forgotPassword')}</Text>
            </TouchableOpacity>
          </>
        ) : null}

        {/* خطوتين: الرقم والكود الأول. كلمة السر الجديدة ما تظهرش غير بعد ما الكود يتأكد. */}
        {showReset && resetStep === 'code' ? (
          <View style={{ gap: 8 }}>
            <Text style={[styles.label, text]}>{t('resetStepCodeIntro')}</Text>
            <View style={styles.field}>
              <Text style={[styles.label, text]}>{t('resetCodeLabel')}</Text>
              <TextInput
                value={recoveryCode}
                onChangeText={setRecoveryCode}
                placeholder={t('recoveryCodeHint')}
                placeholderTextColor={color.placeholder}
                autoCapitalize="none"
                style={[styles.input, text, webNoOutline]}
              />
            </View>
            {error ? <Text style={[styles.error, text]}>{error}</Text> : null}
            <TouchableOpacity
              style={[
                styles.button,
                (resetBusy || normalizePhone(identifier) === null || recoveryCode.trim().length === 0) && styles.buttonDisabled,
              ]}
              disabled={resetBusy || normalizePhone(identifier) === null || recoveryCode.trim().length === 0}
              onPress={async () => {
                setResetBusy(true);
                setError(null);
                try {
                  const result = await checkRecoveryCode(identifier, recoveryCode.trim());
                  if (result.ok) {
                    setResetStep('password');
                  } else if (result.error === 'RECOVERY_LOCKED') setError(t('resetLocked'));
                  else if (result.error === 'NO_RECOVERY_CODE') setError(t('resetNoCode'));
                  else if (result.error === 'PHONE_NOT_REGISTERED') setError(t('phoneNotRegistered'));
                  else if (result.error === 'WRONG_RECOVERY_CODE') setError(t('resetWrongCode', { n: String(result.left ?? 0) }));
                  else setError(readableDbError(result.error ?? t('tryAgain')));
                } catch (caught) {
                  setError(readableAuthError(caught));
                } finally {
                  setResetBusy(false);
                }
              }}>
              <Text style={styles.buttonText}>{resetBusy ? t('creating') : t('resetCheckCode')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {showReset && resetStep === 'password' ? (
          <View style={{ gap: 8 }}>
            <Text style={[styles.notice, text]}>{t('resetCodeOk')}</Text>
            <PasswordField
              label={t('resetNewPassword')}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder={t('passwordNewHint')}
              autoComplete="new-password"
              textContentType="newPassword"
            />
            <PasswordField
              label={t('confirmPassword')}
              value={newPassword2}
              onChangeText={setNewPassword2}
              placeholder={t('confirmHint')}
              autoComplete="new-password"
              textContentType="newPassword"
              invalid={newPassword2.length > 0 && newPassword2 !== newPassword}
            />
            {newPassword2.length > 0 && newPassword2 !== newPassword ? (
              <Text style={[styles.error, text]}>{t('passwordsDiffer')}</Text>
            ) : null}
            {error ? <Text style={[styles.error, text]}>{error}</Text> : null}
            <TouchableOpacity
              style={[styles.button, (resetBusy || newPassword.length < 6 || newPassword !== newPassword2) && styles.buttonDisabled]}
              disabled={resetBusy || newPassword.length < 6 || newPassword !== newPassword2}
              onPress={async () => {
                setResetBusy(true);
                setError(null);
                try {
                  const result = await resetPasswordWithCode(identifier, recoveryCode.trim(), newPassword);
                  if (result.ok) {
                    // رجوع لشاشة الدخول والرقم متكتب.
                    setShowReset(false);
                    setResetStep('code');
                    setRecoveryCode('');
                    setNewPassword('');
                    setNewPassword2('');
                    setPassword('');
                    setResetNotice(t('resetPasswordDone'));
                  } else if (result.error === 'RECOVERY_LOCKED') setError(t('resetLocked'));
                  else if (result.error === 'NO_RECOVERY_CODE') setError(t('resetNoCode'));
                  else if (result.error === 'PHONE_NOT_REGISTERED') setError(t('phoneNotRegistered'));
                  else if (result.error === 'PASSWORD_TOO_SHORT') setError(t('needPassword'));
                  else if (result.error === 'WRONG_RECOVERY_CODE') {
                    setResetStep('code');
                    setError(t('resetWrongCode', { n: String(result.left ?? 0) }));
                  } else setError(readableDbError(result.error ?? t('tryAgain')));
                } catch (caught) {
                  setError(readableAuthError(caught));
                } finally {
                  setResetBusy(false);
                }
              }}>
              <Text style={styles.buttonText}>{resetBusy ? t('creating') : t('resetSubmit')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {showReset ? (
          <TouchableOpacity
            onPress={() => {
              setShowReset(false);
              setResetStep('code');
              setRecoveryCode('');
              setNewPassword('');
              setNewPassword2('');
              setError(null);
            }}
            style={styles.switchRow}>
            <Text style={[styles.forgot, text]}>{t('resetBackToSignIn')}</Text>
          </TouchableOpacity>
        ) : (
          <>
            {resetNotice ? <Text style={[styles.notice, text]}>{resetNotice}</Text> : null}
            {error ? <Text style={[styles.error, text]}>{error}</Text> : null}

            <TouchableOpacity
              style={[styles.button, busy && styles.buttonDisabled]}
              disabled={busy}
              onPress={onSubmit}>
              <Text style={[styles.buttonText, busy && styles.buttonTextDisabled]}>
                {busy ? t('signingIn') : t('signIn')}
              </Text>
            </TouchableOpacity>
          </>
        )}

        {!showReset ? (
        <TouchableOpacity onPress={() => setByEmail((v) => !v)} style={styles.switchRow}>
          <Text style={styles.switchText}>
            {byEmail ? t('signInWithPhone') : t('signInWithEmail')}
          </Text>
        </TouchableOpacity>
        ) : null}

        <View style={{ marginTop: 24 }}>
        </View>

        <View style={[styles.footer, row]}>
          <Text style={styles.footerText}>{t('newHere')}</Text>
          <Link href="/sign-up" style={styles.link}>
            {t('createAccount')}
          </Link>
        </View>

        <View style={[styles.footer, row]}>
          <Link href="/privacy" style={styles.link}>
            سياسة الخصوصية
          </Link>
          <Text style={styles.footerText}>·</Text>
          <Link href="/terms" style={styles.link}>
            الشروط والأحكام
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: color.bg },
  container: { flexGrow: 1, padding: 20, paddingTop: 40, gap: 4, backgroundColor: color.bg },
  top: { alignItems: 'center', justifyContent: 'space-between', marginBottom: 26 },
  brand: { fontSize: 30, fontWeight: '700', color: color.ink },
  title: { ...T.h1, marginTop: 8, marginBottom: 6, color: color.ink },
  zoneLine: { ...T.small, color: color.muted, marginBottom: 18 },
  field: { marginBottom: 14, gap: 7 },
  label: { ...T.caption, color: color.muted },
  input: {
    borderWidth: 1.5,
    borderColor: color.line,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: color.ink,
    backgroundColor: color.surface,
  },
  error: { color: color.danger, fontSize: 14, marginBottom: 8 },
  button: {
    marginTop: 12,
    backgroundColor: color.primary,
    borderRadius: radius.md,
    minHeight: 54,
    justifyContent: 'center',
    alignItems: 'center',
    ...shadow.card,
  },
  // المقفول سطح رمادي دافي ونص خفيف، مش أحمر باهت: الأحمر معناه "دوس".
  buttonDisabled: { backgroundColor: color.line, shadowColor: 'transparent', shadowOpacity: 0, elevation: 0 },
  buttonTextDisabled: { color: color.faint },
  buttonText: { color: color.surface, fontSize: 16.5, fontWeight: '700' },
  footer: { gap: 6, marginTop: 20, justifyContent: 'center' },
  footerText: { color: color.muted, fontSize: 15 },
  link: { color: color.primary, fontSize: 15, fontWeight: '700' },
  checkRow: { alignItems: 'flex-start', gap: 12, marginTop: 8, marginBottom: 8 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: color.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    backgroundColor: color.surface,
  },
  boxOn: { backgroundColor: color.primary, borderColor: color.primary },
  tick: { color: color.white, fontSize: 14, fontWeight: '700', lineHeight: 18 },
  checkText: { flex: 1, gap: 2 },
  checkLabel: { ...T.bodyStrong, color: color.ink },
  checkNote: { ...T.small, color: color.muted },
  notice: { ...T.small, color: color.success, marginTop: 4 },
  forgot: { ...T.small, color: color.primary, marginTop: 6, marginBottom: 8, fontWeight: '700' },
  forgotOff: { color: color.faint },
  switchRow: { marginTop: 14, alignItems: 'center' },
  switchText: { color: color.primary, fontSize: 13, fontWeight: '700' },
});
