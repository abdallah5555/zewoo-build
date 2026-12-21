import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { Badge, Btn, Card, H1, Loading, Note, P, Screen } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { color } from '../../src/design/tokens';
import { readableDbError } from '../../src/lib/messages';
import { distributorMyFlags, type MyFlags } from '../../src/lib/distributors';

/**
 * شاشة المساعد: بتعرض الصلاحيات اللي الموزّع فتحها له بالظبط. اللي مقفول
 * بيبان مقفول — مش مخفي — عشان يعرف يسأل الموزّع عليه بدل ما يفضل يدوّر.
 */
export default function DistributorTeamScreen() {
  const [flags, setFlags] = useState<MyFlags | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setFlags(await distributorMyFlags());
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) return <Screen><Loading /></Screen>;

  const rows: { key: keyof MyFlags; label: string }[] = [
    { key: 'can_view_orders', label: 'الأوردرات' },
    { key: 'can_view_shops', label: 'المحلات' },
    { key: 'can_approve_shops', label: 'موافقة المحلات' },
    { key: 'can_view_couriers', label: 'المندوبين' },
    { key: 'can_view_money', label: 'الفلوس' },
  ];

  return (
    <Screen>
      <H1>صلاحياتي</H1>
      {error ? <Note tone="danger">{error}</Note> : null}

      {!flags?.is_assistant ? (
        <Card>
          <P>إنت مش مساعد عند موزّع. الصلاحيات دي الموزّع اللي بيحددها.</P>
          <Btn label="رجوع" kind="secondary" onPress={() => router.back()} />
        </Card>
      ) : (
        <Card>
          {/* الصفوف كانت ملزوقة في بعضها: خمس صفوف في ~١٠٠ بكسل، والفرق بين
              «مفتوح» و«مقفول» بيتقري بالعين المجهدة. الحشو الرأسي بيفصلهم. */}
          {rows.map((item) => (
            <View key={String(item.key)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 7 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13.5, fontWeight: '700', color: color.ink }}>{item.label}</Text>
              </View>
              <Badge label={flags[item.key] ? 'مفتوح' : 'مقفول'} tone={flags[item.key] ? 'ok' : 'danger'} />
            </View>
          ))}
          <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.faint, lineHeight: 19 }}>
            الصلاحيات بتتغير من الموزّع. لو محتاج حاجة مقفولة، كلّمه.
          </Text>
        </Card>
      )}
    </Screen>
  );
}
