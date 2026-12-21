import * as Linking from 'expo-linking';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { Btn, Card, Field, H2, Note, P } from './ui';
import { useI18n } from '../lib/i18n';
import { normalizePhone } from '../lib/phone';
import { supabase } from '../lib/supabase';
import { SUPPORT_NUMBER, supportWhatsappLink, whatsappConfirmLink } from '../lib/whatsapp';
import { readableDbError } from '../lib/messages';

/**
 * Confirms the account's number by having the person send a short code to the
 * business WhatsApp. Nothing here blocks anyone: the number simply stays
 * unverified until it is proven, and the caller decides when it matters.
 *
 * The code is what proves the number, not the sender, so a WhatsApp username
 * with no phone fields still works.
 */
/**
 * رقم واتساب البيزنس مش متاح دلوقتي (اتشال من واتساب ولسه على الـ API).
 * بنخفي زرار واتساب من الشاشة وبنسيب المسار في الكود زي ما هو، عشان يرجع
 * أول ما الرقم يشتغل تاني: بدّل القيمة دي لـ true وخلاص.
 */
const WHATSAPP_REACHABLE = false;

export function NumberConfirm({
  phone,
  confirmed,
  onChanged,
  body,
}: {
  phone: string | null;
  confirmed: boolean;
  onChanged: () => void;
  /** كلام بديل للشرح، لكل دور عنده نفس البوابة بمعنى مختلف. */
  body?: string;
}) {
  const { t, text } = useI18n();
  const [code, setCode] = useState<string | null>(null);
  const [number, setNumber] = useState(phone ?? '');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => {
    const { data, error: readError } = await supabase
      .from('profiles')
      .select('number_confirmed')
      .single();
    if (readError) return;
    if (data?.number_confirmed) {
      setWaiting(false);
      setCode(null);
      onChanged();
    }
  }, [onChanged]);

  // The webhook writes the flag, not this screen, so the screen listens for it.
  useEffect(() => {
    if (confirmed) return;
    const channel = supabase
      .channel('number-confirm')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, () => {
        check();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [check, confirmed]);

  // Coming back to the app is the other moment worth re-reading.
  useEffect(() => {
    if (confirmed) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => subscription.remove();
  }, [check, confirmed]);

  async function saveNumber() {
    const normalized = normalizePhone(number);
    if (!normalized) return setError(t('numberNoPhone'));
    setBusy(true);
    setError(null);
    try {
      const { error: writeError } = await supabase
        .from('profiles')
        .update({ phone: normalized })
        .eq('id', (await supabase.auth.getUser()).data.user?.id ?? '');
      if (writeError) throw writeError;
      onChanged();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  }

  async function getCode() {
    setBusy(true);
    setError(null);
    try {
      const { data, error: callError } = await supabase.rpc('request_number_code');
      if (callError) throw callError;
      const result = data as { ok?: boolean; code?: string; already?: boolean; reason?: string };
      if (result?.already) {
        onChanged();
        return;
      }
      if (!result?.ok || !result.code) {
        setError(t('numberTooMany'));
        return;
      }
      setCode(result.code);
      setWaiting(true);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  }

  if (confirmed) {
    return (
      <Card>
        <H2 style={text}>{t('numberConfirmTitle')}</H2>
        <Note tone="ok">{t('numberConfirmedBadge')}</Note>
      </Card>
    );
  }

  return (
    <Card>
      <H2 style={text}>{t('numberConfirmTitle')}</H2>
      <P muted style={text}>
        {body ?? t('numberConfirmBody')}
      </P>
      {error ? <Note tone="danger">{error}</Note> : null}

      {!phone ? (
        <>
          <Field
            label={t('phone')}
            value={number}
            onChangeText={setNumber}
            placeholder="01012345678"
            keyboardType="phone-pad"
          />
          <Btn label={t('numberSavePhone')} kind="ghost" busy={busy} onPress={saveNumber} />
        </>
      ) : null}

      {/* زرار الكود مش بيتعرض طول ما مسار واتساب مقفول: كان بيدي كود الشخص
          ميعرفش يبعته لحاجة، وتحته سطر بيقول له إن الإدارة هي اللي بتأكد. */}
      {phone && !code && WHATSAPP_REACHABLE ? <Btn label={t('numberGetCode')} busy={busy} onPress={getCode} /> : null}

      {code ? (
        <>
          <P muted style={text}>{t('numberCodeHint')}</P>
          <Note tone="warn">{code}</Note>
          {WHATSAPP_REACHABLE ? (
            <Btn label={t('numberOpenWhatsapp')} onPress={() => Linking.openURL(whatsappConfirmLink(code))} />
          ) : (
            // زر واتساب مش بيتعرض دلوقتي: الرقم اللي التحقق بيبعت له رقم
            // اختبار بتاع Meta، وده بيودّي العميل يبعت رسالة حقيقية لرقم أجنبي.
            <>
            <Note tone="warn">
              تأكيد الرقم على واتساب لسه مش شغّال. لحد ما يشتغل، إدارة زيو دليفري بتأكد الرقم بنفسها، أو كلّمنا على {SUPPORT_NUMBER}.
            </Note>
            <Btn
              label="كلّمنا على واتساب"
              kind="ghost"
              onPress={() => Linking.openURL(supportWhatsappLink('عايز أأكد رقمي على زيو دليفري'))}
            />
            </>
          )}
          <Btn
            label={t('numberCheckAgain')}
            kind="ghost"
            busy={busy}
            onPress={async () => {
              setBusy(true);
              await check();
              setBusy(false);
            }}
          />
          {waiting ? (
            <P muted style={text}>
              {t('numberPending')}
            </P>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}
