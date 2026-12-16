import {
  Pressable,
  StyleSheet,
  View
} from 'react-native';

import { c } from './ui';
import { useI18n } from '../lib/i18n';
import { Text } from './Text';
import { color } from '../design/tokens';

/** Two chips: Arabic and English. The choice sticks between launches. */
export function LanguageSwitch() {
  const { lang, setLang, row } = useI18n();
  return (
    <View style={[styles.wrap, row]}>
      <Pressable
        onPress={() => setLang('ar')}
        style={[styles.chip, lang === 'ar' && styles.chipOn]}>
        <Text style={[styles.label, lang === 'ar' && styles.labelOn]}>العربية</Text>
      </Pressable>
      <Pressable
        onPress={() => setLang('en')}
        style={[styles.chip, lang === 'en' && styles.chipOn]}>
        <Text style={[styles.label, lang === 'en' && styles.labelOn]}>English</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.bg,
  },
  chipOn: { backgroundColor: c.ink, borderColor: c.ink },
  label: { fontSize: 13, color: c.muted, fontWeight: '600' },
  labelOn: { color: color.white },
});
