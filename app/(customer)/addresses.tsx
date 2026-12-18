import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, H1, H2, Note, P, Screen, Tap } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { RoleTabs } from '../../src/components/RoleTabs';
import { deleteAddress, myAddresses, setDefaultAddress, type SavedAddress } from '../../src/lib/addresses';
import { readableDbError } from '../../src/lib/messages';
import { useI18n } from '../../src/lib/i18n';
import { color, space, type as T } from '../../src/design/tokens';

/**
 * العناوين المحفوظة: شاشة حقيقية بدل ما كان الزرار بيفتح السلة.
 * الإضافة نفسها لسه على الخريطة في السلة (هي المكان الوحيد اللي فيه خريطة
 * وبيتحسب منه التوصيل)، والشاشة دي بتوريك اللي محفوظ وبتخليك تغيّر
 * الافتراضي أو تمسح.
 */
export default function CustomerAddresses() {
  const { t, text } = useI18n();
  const router = useRouter();
  const [rows, setRows] = useState<SavedAddress[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    let alive = true;
    myAddresses()
      .then((next) => {
        if (alive) {
          setRows(next);
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (alive) {
          setRows([]);
          setError(readableDbError(String((caught as Error)?.message ?? caught)));
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  useFocusEffect(load);

  async function makeDefault(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await setDefaultAddress(id);
      setRows((prev) => (prev ?? []).map((row) => ({ ...row, is_default: row.id === id })));
    } catch (caught) {
      setError(readableDbError(String((caught as Error)?.message ?? caught)));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await deleteAddress(id);
      setRows((prev) => (prev ?? []).filter((row) => row.id !== id));
    } catch (caught) {
      setError(readableDbError(String((caught as Error)?.message ?? caught)));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Screen footer={<RoleTabs role="customer" active="profile" />}>
      <H1 style={text}>العناوين المحفوظة</H1>
      {error ? <Note tone="danger">{error}</Note> : null}

      {rows === null ? <P muted style={text}>بنحمّل عناوينك…</P> : null}

      {rows !== null && rows.length === 0 ? (
        <Card>
          <H2 style={text}>لسه مفيش عنوان محفوظ</H2>
          <P muted style={text}>
            حدد مكانك على الخريطة مرة واحدة من السلة، وهيفضل محفوظ وتقدر تختاره في أي أوردر جاي.
          </P>
        </Card>
      ) : null}

      {(rows ?? []).map((row) => (
        <Card key={row.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[T.h2, text]} numberOfLines={1}>
                {row.label}
              </Text>
              <Text style={[T.small, text, { color: color.muted }]} numberOfLines={3}>
                {row.address_text}
              </Text>
              <Text style={[T.small, { color: color.faint }]} numberOfLines={1}>
                {`\u2066${row.lat.toFixed(5)}, ${row.lng.toFixed(5)}\u2069`}
              </Text>
            </View>
            {row.is_default ? <Badge label="الافتراضي" tone="ok" /> : null}
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
            {row.is_default ? null : (
              <View style={{ flex: 1 }}>
                <Btn
                  label="خليه الافتراضي"
                  kind="ghost"
                  small
                  busy={busyId === row.id}
                  onPress={() => makeDefault(row.id)}
                />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Btn label="امسح العنوان" kind="ghost" small busy={busyId === row.id} onPress={() => remove(row.id)} />
            </View>
          </View>
        </Card>
      ))}

      <Card>
        <P muted style={text}>عايز عنوان جديد؟ حدده على الخريطة من السلة وقت الطلب، وهيتحفظ لوحده.</P>
        <Btn label="افتح السلة وأضف عنوان" kind="secondary" onPress={() => router.push('/basket' as never)} />
      </Card>

      <Tap onPress={() => router.back()}>
        <View style={{ paddingVertical: space.md, alignItems: 'center' }}>
          <Text style={[T.small, text, { color: color.muted, textAlign: 'center' }]}>رجوع</Text>
        </View>
      </Tap>
    </Screen>
  );
}
