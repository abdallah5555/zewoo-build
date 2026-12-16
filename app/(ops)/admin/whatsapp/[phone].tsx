import { color } from '../../../../src/design/tokens';
import { readableDbError } from '../../../../src/lib/messages';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { AppBar, Badge, Btn, Card, Field, Loading, Note, P, Screen, Tap, c } from '../../../../src/components/ui';
import { ltrText } from '../../../../src/lib/format';
import {
  waReply,
  waSetHandler,
  waSetState,
  waThread,
  waTime,
  type WaMessage,
  type WaThread,
} from '../../../../src/lib/waInbox';

// "accepted" معناها إن واتساب خد الرسالة، مش إنها وصلت. بنقول "بيتبعت…"
// لحد ما يجي تأكيد التسليم، وبعدها بس بنقول اتبعتت أو فشلت.
const STATUS_LABELS: Record<string, string> = {
  accepted: 'بيتبعت…',
  sent: 'اتبعتت',
  delivered: 'وصلت للموبايل',
  read: 'اتقرت',
  failed: 'مش اتبعتت',
};

const KIND_LABELS: Record<string, string> = {
  image: '📷 صورة',
  location: '📍 موقع',
  audio: '🎤 رسالة صوتية',
  document: '📎 ملف',
  video: '🎬 فيديو',
  sticker: '🙂 استيكر',
  contacts: '👤 جهة اتصال',
};

/**
 * أخطاء واتساب بتيجي إنجليزي وكود. اللي بيقرا الشاشة مش لازم يشوفها،
 * بس الفريق محتاجها، فبنقول المعنى بالعربي ونسيب النص الأصلي ورا «تفاصيل».
 */
function whatsappErrorAr(raw: string | null | undefined): string {
  const text = (raw ?? '').toLowerCase();
  if (text.includes('131030') || text.includes('allowed list')) return 'الرقم ده مش مسجل في قائمة الأرقام المسموح لها';
  if (text.includes('131047') || text.includes('re-engagement')) return 'عدّت ٢٤ ساعة على آخر رسالة من العميل، محتاجين قالب معتمد';
  if (text.includes('131026')) return 'الرسالة مش واصلة للرقم ده';
  if (text.includes('130429') || text.includes('rate limit')) return 'بعتناه رسايل كتير في وقت قصير، استنى شوية وجرّب';
  if (text.includes('190') || text.includes('access token')) return 'الاتصال بواتساب محتاج تجديد من الإدارة';
  return 'واتساب رفض الرسالة';
}

const bodyOf = (m: WaMessage) => (m.body && m.body.trim() ? m.body : KIND_LABELS[m.kind] ?? '[رسالة]');

const whoOf = (m: WaMessage) => (m.direction === 'in' ? 'العميل' : m.author === 'human' ? 'إنت' : 'البوت');

export default function AdminWhatsAppThread() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const [thread, setThread] = useState<WaThread | null>(null);
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendCode, setSendCode] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const scroller = useRef<any>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setThread(await waThread(String(phone)));
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل المحادثة'));
    } finally {
      setLoading(false);
    }
  }, [phone]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const conversation = thread?.conversation ?? null;
  const displayName = conversation?.name?.trim() ?? '';
  const rawNumber = conversation?.phone ?? String(phone);
  // لو مفيش اسم حقيقي، الرقم هو العنوان، ومش بنكرره تحتيه.
  const hasName = displayName.length > 0 && !/^[+\d\s()-]+$/.test(displayName);
  const barTitle = hasName ? displayName : ltrText(rawNumber);
  const barSubtitle = hasName ? ltrText(rawNumber) : undefined;
  const messages = thread?.messages ?? [];
  const humanHandles = conversation?.handler === 'human';

  const send = async () => {
    const body = reply.trim();
    if (!body) return;
    setBusy(true);
    setSendError(null);
    setSendCode(null);
    try {
      const result = await waReply(String(phone), body);
      if (!result.ok) {
        // الجملة العربية هي العنوان، وكود واتساب تحتها للفريق.
        setSendError(result.message ?? 'الرسالة مابعتتش من واتساب.');
        setSendCode([result.code, result.error].filter(Boolean).join(' · ') || null);
        return;
      }
      setReply('');
      await load();
    } catch (e: any) {
      setSendError('الرسالة مابعتتش. اتأكد من النت وجرّب تاني.');
      setSendCode(String(readableDbError(e?.message ?? '')));
    } finally {
      setBusy(false);
    }
  };

  const changeHandler = async (next: 'bot' | 'human') => {
    setBusy(true);
    setError(null);
    try {
      await waSetHandler(String(phone), next);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش نفع'));
    } finally {
      setBusy(false);
    }
  };

  const changeState = async (next: 'open' | 'done') => {
    setBusy(true);
    setError(null);
    try {
      await waSetState(String(phone), next);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش نفع'));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading label="بتحممّل" />;

  return (
    <Screen
      scroll={false}
      header={
        <AppBar
          title={barTitle}
          subtitle={barSubtitle}
          onBack={() => router.push('/admin/whatsapp' as any)}
        />
      }
      footer={
        <View style={{ gap: 8 }}>
          {sendError ? <Note tone="danger">{sendError}</Note> : null}
          {sendCode ? <P muted>{`كود واتساب (للفريق): ${sendCode}`}</P> : null}
          <Field
            label={humanHandles ? 'ردك للعميل' : 'اكتب ردك (البوت هيقف على المحادثة دي أول ما تبعت)'}
            value={reply}
            onChangeText={setReply}
            multiline
            placeholder="اكتب هنا…"
            style={{ minHeight: 64, textAlignVertical: 'top' }}
          />
          <Btn label="ابعت" busy={busy} disabled={reply.trim().length === 0} onPress={send} />
        </View>
      }
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6, gap: 8 }}>
        <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6 }}>
          <Badge label={humanHandles ? 'إنسان بيرد' : 'البوت بيرد'} tone={humanHandles ? 'warn' : 'chip'} />
          {conversation?.state === 'done' ? <Badge label="خلصت" tone="ok" /> : null}
          <Badge label={`${messages.length} رسائل`} />
        </View>
        <P muted>
          {humanHandles
            ? conversation?.state === 'done'
              ? 'البوت واقف عليها لأنها متعلّمة خلصت. لو حبّ ترجّعه، اضغط «رجّعها للبوت» بعد ما تفتحها تاني.'
              : 'البوت واقف في المحادثة دي، الرد منك.'
            : 'البوت بيرد لوحده. أول ما تبعت رسالة من هنا أو تعلّمها «خلصت»، بيقف ويسيبها لك.'}
        </P>
        <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
          {humanHandles ? (
            <Btn label="رجّعها للبوت" kind="ok" small busy={busy} onPress={() => changeHandler('bot')} />
          ) : (
            <Btn label="خدها من البوت" kind="ghost" small busy={busy} onPress={() => changeHandler('human')} />
          )}
          {conversation?.state === 'done' ? (
            <Btn label="افتحها تاني" kind="ghost" small busy={busy} onPress={() => changeState('open')} />
          ) : (
            <Btn label="علّمها خلصت (بيوقف البوت)" kind="ghost" small busy={busy} onPress={() => changeState('done')} />
          )}
        </View>
        {error ? <Note tone="danger">{error}</Note> : null}
      </View>

      <ScrollView
        ref={scroller}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 12, gap: 8 }}
      >
        {messages.length === 0 ? <Note>مفيش رسايل في المحادثة دي لسه.</Note> : null}
        {messages.map((m) => (
          <View
            key={m.id}
            style={{ alignItems: m.direction === 'in' ? 'flex-start' : 'flex-end' }}
          >
            <View
              style={{
                maxWidth: '88%',
                backgroundColor: m.direction === 'in' ? c.soft : m.author === 'human' ? color.successSoft : color.surfaceAlt,
                borderWidth: 1,
                borderColor: c.line,
                borderRadius: 14,
                padding: 10,
                gap: 4,
              }}
            >
              <P style={{ fontSize: 12, color: c.muted }}>
                {whoOf(m)} · {waTime(m.created_at)}
              </P>
              <P>{bodyOf(m)}</P>
              {m.direction === 'out' && m.status ? (
                <View style={{ gap: 2 }}>
                  <P style={{ fontSize: 11, color: m.status === 'failed' ? c.danger : c.muted }}>
                    {STATUS_LABELS[m.status] ?? 'استنى التأكيد'}
                    {m.status === 'failed' ? ` — ${whatsappErrorAr(m.error)}` : ''}
                  </P>
                  {m.status === 'failed' && m.error ? (
                    <Tap onPress={() => setOpenError(openError === m.id ? null : m.id)}>
                      <P style={{ fontSize: 10.5, color: c.muted }}>
                        {openError === m.id ? m.error : 'تفاصيل الخطأ ›'}
                      </P>
                    </Tap>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}
