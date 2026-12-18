import { useState } from 'react';
import { Modal, TextInput, View } from 'react-native';
import { usePathname } from 'expo-router';

import { Btn, Chip, P, Tap } from './ui';
import { Text } from './Text';
import { noteAction, reportError, type ReportType } from '../lib/errorReport';
import { color, space } from '../design/tokens';

/**
 * «كلّمنا»: مدخل واحد في كل شاشة لكل دور، وجواه اختيارين:
 * في مشكلة (بتوصل لفريق التشغيل على طول) أو عندي اقتراح (بتتجمع وتتقرا في تبويب الأوبس).
 */
export function ContactButton() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ReportType>('problem');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  function reset() {
    setOpen(false);
    setNote('');
    setDone(false);
    setType('problem');
  }

  async function send() {
    setBusy(true);
    noteAction(`user sent ${type}`);
    const ok = await reportError({
      message: type === 'problem' ? 'المستخدم بلّغ عن مشكلة' : 'المستخدم بعت اقتراح',
      screen: pathname,
      note: note || null,
      source: 'user',
      type,
    });
    setBusy(false);
    setDone(ok);
  }

  return (
    <>
      <Tap onPress={() => { setDone(false); setOpen(true); }} accessibilityLabel="كلّمنا">
        <View
          style={{
            alignSelf: 'flex-start',
            paddingHorizontal: 12,
            paddingVertical: 9,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: color.line,
            backgroundColor: color.surface,
          }}>
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.muted }}>كلّمنا</Text>
        </View>
      </Tap>

      <Modal visible={open} transparent animationType="fade" onRequestClose={reset}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.35)', justifyContent: 'center', padding: space.lg }}>
          <View style={{ backgroundColor: color.surface, borderRadius: 18, padding: space.lg, gap: space.sm }}>
            {done ? (
              <>
                <Text style={{ fontSize: 16, fontWeight: '800', color: color.ink }}>
                  {type === 'problem' ? 'وصلت، شكراً.' : 'وصل اقتراحك، شكراً.'}
                </Text>
                <P muted>
                  {type === 'problem'
                    ? 'هنبص عليها على طول. مفيش حاجة تانية محتاجة منك.'
                    : 'الاقتراحات بتتجمع وتتقري كل يوم، وهنشوفه.'}
                </P>
                <Btn label="تمام" onPress={reset} />
              </>
            ) : (
              <>
                <Text style={{ fontSize: 16, fontWeight: '800', color: color.ink }}>كلّمنا</Text>
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <Chip label="في مشكلة" active={type === 'problem'} onPress={() => setType('problem')} />
                  <Chip label="عندي اقتراح" active={type === 'suggestion'} onPress={() => setType('suggestion')} />
                </View>
                <P muted>
                  {type === 'problem'
                    ? 'هنبعت الشاشة اللي انت فيها وآخر خطواتك، من غير أرقام ولا كلمات سر.'
                    : 'قول لنا إيه اللي نفسك يتظبط أو يتضاف.'}
                </P>
                <TextInput
                  value={note}
                  onChangeText={setNote}
                  placeholder={type === 'problem' ? 'مثال: ضغطت حفظ ووقف' : 'مثال: نفسي أشوف آخر طلب ليا بسرعة'}
                  placeholderTextColor={color.faint}
                  multiline
                  style={{
                    minHeight: 84,
                    borderWidth: 1,
                    borderColor: color.line,
                    borderRadius: 12,
                    padding: 10,
                    textAlign: 'right',
                    color: color.ink,
                  }}
                />
                <Btn label="ابعت" busy={busy} onPress={send} />
                <Btn label="إلغاء" kind="ghost" onPress={reset} />
              </>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}
