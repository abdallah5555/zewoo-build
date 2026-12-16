import { color } from '../design/tokens';
import { useRouter } from 'expo-router';
import { Linking, View } from 'react-native';

import { Btn, Card, Divider, H1, H2, P, Screen } from './ui';
import { SUPPORT_NUMBER, supportWhatsappLink } from '../lib/whatsapp';
import { Text } from './Text';

export type LegalSection = {
  heading: string;
  /** Lines that read as plain sentences. */
  body?: string[];
  /** Lines that read as a list of points. */
  points?: string[];
};

/**
 * The privacy page and the terms page share one shape: a title, a short
 * opening line, numbered sections, and the two links at the bottom. Nothing
 * here is legal boilerplate: every line describes something the app really
 * does, and the contact is the business WhatsApp number.
 */
export function LegalPage({
  title,
  updated,
  intro,
  sections,
  other,
}: {
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
  other: { label: string; href: '/privacy' | '/terms' };
}) {
  const router = useRouter();
  const rtl = { textAlign: 'right' as const, writingDirection: 'rtl' as const };

  return (
    <Screen>
      <Btn label="رجوع" kind="ghost" small onPress={() => router.replace('/sign-in')} />
      <H1 style={rtl}>{title}</H1>
      <P muted style={rtl}>
        {updated}
      </P>
      <Card>
        <P style={rtl}>{intro}</P>
      </Card>

      {sections.map((section, index) => (
        <Card key={section.heading}>
          <H2 style={rtl}>
            {index + 1}. {section.heading}
          </H2>
          {section.body?.map((line) => (
            <P key={line} style={rtl}>
              {line}
            </P>
          ))}
          {section.points?.map((line) => (
            <View key={line} style={{ flexDirection: 'row-reverse', gap: 8, alignItems: 'flex-start' }}>
              <Text style={[rtl, { color: color.ink2 }]}>•</Text>
              <Text style={[rtl, { flex: 1, color: color.ink, lineHeight: 24 }]}>{line}</Text>
            </View>
          ))}
        </Card>
      ))}

      <Card>
        <H2 style={rtl}>كلمنا</H2>
        <P style={rtl}>أي سؤال عن البيانات أو عن الشروط، كلمنا على واتساب أو على الإيميل:</P>
        {/* الرقم لازم يفتح واتساب بدوسة. رقم مكتوب لوحده بيتنسخ غلط. */}
        <Btn
          label={`واتساب ${SUPPORT_NUMBER}`}
          kind="secondary"
          onPress={() => Linking.openURL(supportWhatsappLink()).catch(() => {})}
        />
        <Text
          selectable
          style={{ writingDirection: 'ltr', textAlign: 'right', fontSize: 16, fontWeight: '600', color: color.ink }}>
          abdallah333355577@gmail.com
        </Text>
        <Divider />
        <Btn label={other.label} kind="ghost" onPress={() => router.replace(other.href)} />
      </Card>
    </Screen>
  );
}
