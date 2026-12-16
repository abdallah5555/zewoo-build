import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Card, H2, Note, P, Toggle } from './ui';
import { askForBiometrics, biometricsStatus, type BiometricStatus } from '../lib/biometrics';
import { buildLine } from '../lib/buildInfo';
import { useI18n } from '../lib/i18n';
import { biometricLockOn, setBiometricLock } from '../lib/remember';

/**
 * قفل البصمة من جوّه التطبيق.
 *
 * قبل كده الاختيار ده كان موجود في شاشة تسجيل الدخول بس، فمين فتح التطبيق وهو
 * مسجل أصلاً عمره ما شافه. هنا بيظهر لكل حد داخل، وبيتفعّل بس بعد ما التليفون
 * يطلب البصمة فعلاً وتنجح، فلو مفيش بصمة متسجلة بيقولك ده بدل ما يسكت.
 */
export function BiometricSetting() {
  const { t, text } = useI18n();
  const [status, setStatus] = useState<BiometricStatus | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    biometricsStatus().then((s) => alive && setStatus(s)).catch(() => alive && setStatus('no-module'));
    biometricLockOn().then((v) => alive && setOn(v)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  async function change(next: boolean) {
    setMessage(null);
    if (!next) {
      await setBiometricLock(false);
      setOn(false);
      return;
    }
    setBusy(true);
    const ok = await askForBiometrics(t('biometricPrompt'), 'settings', t('cancel'));
    setBusy(false);
    if (!ok) {
      setMessage(t('biometricNotConfirmed'));
      return;
    }
    await setBiometricLock(true);
    setOn(true);
    setMessage(t('biometricNowOn'));
  }

  if (status === null) return null;
  const unavailable =
    status === 'ok'
      ? null
      : status === 'not-enrolled'
        ? t('biometricNotEnrolled')
        : status === 'no-hardware'
          ? t('biometricNoHardware')
          : t('biometricNoModule');

  return (
    <Card>
      <H2>{t('biometricLock')}</H2>
      <P>{t('biometricNote')}</P>
      <View style={{ alignItems: 'flex-start' }}>
        <Toggle value={on} onChange={change} disabled={busy || status !== 'ok'} />
      </View>
      {unavailable ? <Note>{unavailable}</Note> : null}
      {message ? <Note>{message}</Note> : null}
      <Note>{buildLine()}</Note>
    </Card>
  );
}
