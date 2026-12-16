import { color, radius, space, type as T } from '../design/tokens';
import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type TextStyle
} from 'react-native';

import { c } from './ui';
import { useI18n } from '../lib/i18n';
import { Text, TextInput } from './Text';

/**
 * A password input that always shows what it received. The text colour is set
 * explicitly because the masked dots came out invisible on the phone with the
 * default colour, and the show/hide toggle lets the person check a typo.
 */
export function PasswordField({
  label,
  value,
  onChangeText,
  placeholder,
  onSubmitEditing,
  autoComplete = 'password',
  textContentType = 'password',
  invalid,
}: {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  placeholder?: string;
  onSubmitEditing?: () => void;
  autoComplete?: 'password' | 'new-password';
  textContentType?: 'password' | 'newPassword';
  invalid?: boolean;
}) {
  const { t, text, row } = useI18n();
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={[styles.label, text]}>{label}</Text>
      <View style={[styles.wrap, row, focused && styles.wrapFocused, invalid && styles.wrapBad]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={color.placeholder}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={autoComplete}
          textContentType={textContentType}
          style={[styles.input, text, webNoOutline]}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={onSubmitEditing}
        />
        <Pressable
          onPress={() => setVisible((v) => !v)}
          hitSlop={8}
          style={styles.toggle}
          accessibilityRole="button">
          <Text style={styles.toggleText}>{visible ? t('hide') : t('show')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** The browser's default focus ring looks like a mistake next to the bordered field. */
export const webNoOutline = { outlineStyle: 'none' } as unknown as TextStyle;

const styles = StyleSheet.create({
  // نفس مقاسات Field بالظبط (1.5px line، radius 14، سطح أبيض، تسمية caption):
  // كان الحد الرمادي القديم والزاوية 12 جنب خانة تانية على نفس الشاشة.
  field: { marginBottom: 14, gap: 7 },
  label: { ...T.caption, color: c.muted },
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: c.line,
    borderRadius: radius.md,
    backgroundColor: color.surface,
  },
  wrapFocused: { borderColor: color.primary },
  wrapBad: { borderColor: c.danger },
  input: {
    flex: 1,
    color: c.ink,
    paddingHorizontal: space.lg,
    paddingVertical: 13,
    fontSize: 16,
  },
  toggle: { paddingHorizontal: 12, paddingVertical: 8 },
  // محايد مش أحمر: الأحمر في التطبيق معناه خطأ، وكلمة حمرا جنب خانة فاضية
  // بتتقرا كتحذير على الخانة قبل ما حد يكتب حرف.
  toggleText: { color: c.muted, fontSize: 14, fontWeight: '600' },
});
