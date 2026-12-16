import { useState, type ReactNode } from 'react';
import { Modal, View } from 'react-native';

import { Btn, Note, P, Row, c } from './ui';
import { useI18n } from '../lib/i18n';
import { color } from '../design/tokens';

/**
 * القاعدة التالتة: **مفيش ضغطة تضيع في السكوت**. أي دوسة يا إما بتنفّذ، يا إما
 * الشاشة بتقول ليه لأ — وزرار مقفول بيبان مقفول، مش زرار بيدوس ويطنّش.
 * واللوحة اللي بتفتح تحت حدود الشاشة = دوسة في السكوت: عشان كده `modal` هو
 * الافتراضي على الويب، واللي بيسيبها جوّه الصف لازم يكون عارف ليه.
 * (0.4.36: كل استخدامات الأوبس بقت `modal`.)
 *
 * An action that cannot be undone does not fire on the tap that started it.
 *
 * The first tap only opens a panel that names exactly what is about to happen —
 * who, which number, how much — and the real button is a different element in a
 * different place. Ops works this panel with a thumb while scrolling a list of
 * cards that all look alike, so the panel is the guard, not politeness.
 */
export function ConfirmAction({
  trigger,
  title,
  lines = [],
  warning,
  confirmLabel,
  onConfirm,
  busy,
  disabled,
  kind = 'primary',
  small = true,
  collapseTrigger = false,
  note,
  onOpenChange,
  modal = false,
}: {
  trigger: string;
  title: string;
  lines?: { label: string; value: string; ltr?: boolean }[];
  warning?: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
  busy?: boolean;
  disabled?: boolean;
  kind?: 'primary' | 'danger' | 'ok' | 'secondary';
  small?: boolean;
  /** لما الشيت يفتح، الزرار اللي فتحه بيختفي: مفيش زرارين بيعملوا نفس الحاجة. */
  collapseTrigger?: boolean;
  /** سطر صغير تحت الزرار: السبب إن الزرار مقفول، مكتوب جنبه مش بعيد عنه. */
  note?: string | null;
  /**
   * على الويب: اللوحة تطلع فوق الشاشة مش جوه الصف. اللوحة اللي بتفتح تحت
   * الصف اللي دُست عليه بتعدّي من غير ما تبان — حصلت مرتين في ليلة واحدة
   * مع اثنين بيبصوا على الشاشة. */
  modal?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { text } = useI18n();
  const [open, setOpenState] = useState(false);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };

  // جسم اللوحة: العنوان، السطور، التحذير، وزرارين.
  const panel = (
    <View
      style={
        modal
          ? ({
              gap: 8,
              borderWidth: 1,
              borderColor: c.line,
              borderRadius: 14,
              padding: 14,
              backgroundColor: color.white,
              width: '100%',
              maxWidth: 460,
            } as never)
          : { gap: 8, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 10, backgroundColor: c.soft }
      }>
      <P style={text}>{title}</P>
      {lines.map((line) => (
        <Row key={line.label} label={line.label} value={line.value} ltr={line.ltr} />
      ))}
      {warning ? <Note tone="danger">{warning}</Note> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Btn small kind="secondary" label="رجوع" onPress={() => setOpen(false)} />
        </View>
        <View style={{ flex: 1 }}>
          <Btn
            small
            kind={kind}
            label={confirmLabel}
            busy={busy}
            onPress={async () => {
              await onConfirm();
              setOpen(false);
            }}
          />
        </View>
      </View>
    </View>
  );

  const overlay = (
    <View
      style={
        {
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          backgroundColor: 'rgba(12,20,32,.45)',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        } as never
      }>
      {panel}
    </View>
  );

  return (
    <View style={{ gap: 8 }}>
      {collapseTrigger && open ? null : (
        <Btn small={small} kind={kind} label={trigger} disabled={disabled} busy={busy && !open} onPress={() => setOpen(true)} />
      )}
      {note ? <P style={[text, { fontSize: 12.5 }]}>{note}</P> : null}
      {open && modal ? (
        // ⚠️ `position: fixed` جوه صف فيه `transform` أو `overflow` بيتحوّل
        // لإحداثيات الصف نفسه، فاللوحة بتطلع بره الشاشة ومحدش شايفها — وده
        // «دوسة ضاعت في السكوت». `Modal` بيرسم على مستوى الـroot (portal)،
        // فمكانه مضمون مهما كان اللي حواليه.
        <Modal transparent visible animationType="none" onRequestClose={() => setOpen(false)}>
          {overlay}
        </Modal>
      ) : open ? (
        <View>{panel}</View>
      ) : null}
    </View>
  );
}

export type { ReactNode };
