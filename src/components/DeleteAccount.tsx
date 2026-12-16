import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Btn, Card, Divider, Field, H2, Note, P } from './ui';
import { useI18n } from '../lib/i18n';
import { egp } from '../lib/format';
import {
  myAccountBlockers,
  myDeletionRequest,
  requestAccountDeletion,
  withdrawAccountDeletion,
  type AccountBlockers,
  type DeletionRequest,
} from '../lib/account';
import { readableDbError } from '../lib/messages';

/**
 * حذف الحساب من داخل التطبيق.
 *
 * لو فيه أوردر لسه ماشي، أو فلوس في إيد المندوب، أو مستندات لسه في المراجعة،
 * الشاشة بتقولها بالأرقام قبل ما الطلب يتسجل، والشخص بيختار: يخلّص الأول، أو
 * يأكد إنه فاهم. الطلب بيتسجل في جدول الإدارة بتشوفه وتتصرف فيه.
 */
export function DeleteAccount() {
  const { t, text } = useI18n();
  const [request, setRequest] = useState<DeletionRequest>(null);
  const [blockers, setBlockers] = useState<AccountBlockers | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRequest(await myDeletionRequest());
    } catch {
      // الشاشة مش هتقع لو الشبكة قطعت؛ الزرار بيفضل موجود.
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function send(acknowledged: boolean) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const result = await requestAccountDeletion(note.trim() ? note.trim() : null, acknowledged);
      if (result.ok) {
        setOpen(false);
        setBlockers(null);
        setNote('');
        setDone(t('deleteAccountDone'));
        await load();
      } else if (result.needs_confirmation) {
        setBlockers(result.blockers);
        setOpen(true);
      }
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const found = await myAccountBlockers();
      // لوحة التأكيد بتظهر دايمًا، حتى لو الحساب نضيف. قبل كده الحساب اللي
      // مفيهوش أوردر ولا فلوس كان بيتسجل طلبه من أول دوسة، والزرار ده جنب
      // «تسجيل الخروج» — واحد داسه بالغلط والطلب اتسجل فعلًا.
      setBlockers(found);
      setOpen(true);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    setBusy(true);
    setError(null);
    try {
      await withdrawAccountDeletion();
      setDone(t('deleteAccountWithdrawn'));
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  }

  const lines: string[] = [];
  if (blockers) {
    if ((blockers.live_orders ?? 0) > 0) {
      lines.push(t('deleteAccountLiveOrders', { n: String(blockers.live_orders) }));
    }
    if ((blockers.shop_live_orders ?? 0) > 0) {
      lines.push(t('deleteAccountShopOrders', { n: String(blockers.shop_live_orders) }));
    }
    if ((blockers.open_cash_cents ?? 0) > 0) {
      lines.push(t('deleteAccountOpenCash', { amount: egp(blockers.open_cash_cents) }));
    }
    if ((blockers.documents_in_review ?? 0) > 0) {
      lines.push(t('deleteAccountDocs', { n: String(blockers.documents_in_review) }));
    }
  }

  return (
    <Card>
      <H2 style={text}>{t('deleteAccountTitle')}</H2>
      <P muted style={text}>
        {t('deleteAccountBody')}
      </P>

      {request ? (
        <View style={{ gap: 8 }}>
          <Note tone="warn">{t('deleteAccountPending', { when: `\u2066${request.created_at.slice(0, 10)}\u2069` })}</Note>
          <Btn label={t('deleteAccountWithdraw')} kind="ghost" small busy={busy} onPress={withdraw} />
        </View>
      ) : open ? (
        <View style={{ gap: 10 }}>
          <Note tone="warn">{t('deleteAccountCheckTitle')}</Note>
          {lines.map((line) => (
            <P key={line} style={text}>
              • {line}
            </P>
          ))}
          {lines.length === 0 ? (
            <P style={text}>
              {'مفيش أوردر شغال ولا فلوس مفتوحة عندك. لو أكدت، هيتحذف حسابك ومستنداتك وعناوينك، ومش هيرجعوا.'}
            </P>
          ) : null}
          <Field
            label={t('deleteAccountNote')}
            value={note}
            onChangeText={setNote}
            placeholder={t('deleteAccountNoteHint')}
            multiline
          />
          <Btn label={t('deleteAccountFinishFirst')} kind="ghost" onPress={() => setOpen(false)} />
          <Btn label={t('deleteAccountUnderstand')} kind="danger" busy={busy} onPress={() => send(true)} />
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Btn label={t('deleteAccountButton')} kind="danger" busy={busy} onPress={start} />
          <P muted style={text}>
            {t('deleteAccountContact')}
          </P>
        </View>
      )}

      {done ? <Note tone="ok">{done}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
      <Divider />
      <P muted style={text}>
        {t('deleteAccountKeepNote')}
      </P>
    </Card>
  );
}
