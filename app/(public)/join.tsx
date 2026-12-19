import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import { Btn, Card, H1, Loading, Note, P, Screen } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { color } from '../../src/design/tokens';
import { APK_URL } from '../../src/components/DownloadPage';
import { distributorNameByCode } from '../../src/lib/distributors';



/**
 * صفحة لينك الموزّع: بتتعرض في المتصفح قبل ما التطبيق يتثبت، فمفيش أي حاجة
 * محتاجة تسجيل دخول. بتقول اسم الموزّع والكود بشكل واضح، وبتنزّل الـAPK.
 * مفيش فتح تلقائي للتطبيق: الـAPK مش على Play والـApp Links مش مضمونة.
 */
export default function JoinScreen() {
  const params = useLocalSearchParams<{ code?: string }>();
  const [name, setName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const raw = Array.isArray(params.code) ? params.code[0] : params.code;
  const code = (raw ?? '').trim().toUpperCase();

  const load = useCallback(async () => {
    if (!code) {
      setLoading(false);
      return;
    }
    try {
      setName(await distributorNameByCode(code));
    } catch {
      setName(null);
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    load();
  }, [load]);

  async function copyCode() {
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(code);
        setCopied(true);
      }
    } catch {
      setCopied(false);
    }
  }

  if (loading) return <Screen><Loading /></Screen>;

  if (!code) {
    return (
      <Screen>
        <H1>زيو دليفري</H1>
        <Card>
          <P>اللينك ناقص كود الموزّع. اطلب من الموزّع يبعتلك اللينك تاني.</P>
          <Btn label="حمّل التطبيق" onPress={() => { if (Platform.OS === 'web') window.location.href = APK_URL; }} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <H1>زيو دليفري</H1>

      <Card>
        <Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>جيت عن طريق</Text>
        <Text style={{ fontSize: 20, fontWeight: '800', color: color.ink }}>{name ?? 'موزّع زيو'}</Text>
      </Card>

      <Card>
        <Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>كودك</Text>
        <Text style={{ fontSize: 34, fontWeight: '800', color: color.primaryDark, letterSpacing: 3 }} selectable>
          {code}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label={copied ? 'اتنسخ' : 'انسخ الكود'} kind="secondary" small onPress={copyCode} />
        </View>
      </Card>

      <Card>
        <Btn
          label="حمّل التطبيق"
          onPress={() => {
            if (Platform.OS === 'web') window.location.href = APK_URL;
          }}
        />
        <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.ink2, lineHeight: 21 }}>
          بعد ما تثبّت التطبيق، اكتب الكود ده في أول شاشة.
        </Text>
      </Card>

      {name === null ? (
        <Note tone="warn">الكود ده مش معروف عندنا. اتأكد من الموزّع قبل ما تكتبه.</Note>
      ) : null}
    </Screen>
  );
}
