import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, Field, H1, H2, Note, P, Screen, Tap } from '../../src/components/ui';
import { MapPin } from '../../src/components/MapPin';
import { Text } from '../../src/components/Text';
import { RoleTabs } from '../../src/components/RoleTabs';
import { deleteAddress, myAddresses, saveAddress, setDefaultAddress, type SavedAddress } from '../../src/lib/addresses';
import { activeZone, type Zone } from '../../src/lib/shops';
import { readableDbError } from '../../src/lib/messages';
import { reportHandled } from '../../src/lib/errorReport';
import { useI18n } from '../../src/lib/i18n';
import { color, space, type as T } from '../../src/design/tokens';

/**
 * العناوين المحفوظة: الشاشة دي بتحفظ العنوان بنفسها.
 *
 * قبل كده كانت بتوريك اللي محفوظ بس، والإضافة على الخريطة في السلة — فالعميل
 * اللي لسه معندوش عنوان كان بيتقاله «افتح السلة» ومفيش حاجة في السلة،
 * والحالة الفاضية في الرئيسية كانت بترميه على شاشة مسدودة. دلوقتي الخريطة
 * والحفظ هنا، والسلة بقت مجرد مكان تاني بيعمل نفس الحاجة.
 */
export default function CustomerAddresses() {
  const { t, text } = useI18n();
  const router = useRouter();
  const [rows, setRows] = useState<SavedAddress[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // إضافة عنوان: خريطة + اسم + حفظ.
  const [zone, setZone] = useState<Zone | null>(null);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [label, setLabel] = useState('');
  const [addressText, setAddressText] = useState('');
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(() => {
    let alive = true;
    myAddresses()
      .then((next) => {
        if (alive) {
          setRows(next);
          setError(null);
          // أول عنوان محفوظ بيمسك الدبوس، عشان الخريطة تفتح على حاجة يعرفها.
          const def = next.find((row) => row.is_default) ?? next[0];
          if (def) setPin((current) => current ?? { lat: def.lat, lng: def.lng });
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

  useEffect(() => {
    let alive = true;
    activeZone()
      .then((current) => {
        if (alive) setZone(current);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  async function useMyLocation() {
    setError(null);
    setNote(null);
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setError(t('allowLocation'));
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPin({ lat: position.coords.latitude, lng: position.coords.longitude });
      if (addressText.trim().length === 0) setAddressText(t('myCurrentLocation'));
    } catch (caught) {
      const message = readableDbError((caught as Error).message);
      reportHandled('addresses use current location', caught);
      setError(message);
    } finally {
      setLocating(false);
    }
  }

  async function saveNew() {
    setError(null);
    setNote(null);
    const name = label.trim();
    if (name.length === 0) {
      setError('اكتب اسم المكان (بيت، شغل…).');
      return;
    }
    if (!pin) {
      setError('حدد مكانك على الخريطة الأول، أو دوس «استخدم موقعي».');
      return;
    }
    setSaving(true);
    try {
      await saveAddress(name, addressText.trim() || name, pin.lat, pin.lng, (rows ?? []).length === 0);
      setLabel('');
      setAddressText('');
      setNote('العنوان اتحفظ.');
      load();
    } catch (caught) {
      setError(readableDbError(String((caught as Error)?.message ?? caught)));
    } finally {
      setSaving(false);
    }
  }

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
      {note ? <Note tone="ok">{note}</Note> : null}

      {rows === null ? <P muted style={text}>بنحمّل عناوينك…</P> : null}

      {rows !== null && rows.length === 0 ? (
        <Card>
          <H2 style={text}>لسه مفيش عنوان محفوظ</H2>
          <P muted style={text}>
            حدد مكانك على الخريطة تحت، سمّي المكان، واضغط حفظ. العنوان هيتحفظ ويتختار لوحده في أول أوردر.
          </P>
        </Card>
      ) : null}

      {(rows ?? []).map((row) => (
        <Card key={row.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[T.h2, text]} numberOfLines={1}>
                {row.label}
              </Text>
              <Text style={[T.small, text, { color: color.muted }]} numberOfLines={3}>
                {row.address_text}
              </Text>
            </View>
            {row.is_default ? <Badge label="الافتراضي" tone="ok" /> : null}
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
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
        <H2 style={text}>عنوان جديد</H2>
        <P muted style={text}>
          {pin
            ? `الدبوس على \u2066${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}\u2069 — حرّكه أو دوس على الخريطة.`
            : 'حرّك الخريطة أو دوس على المكان اللي انت فيه، أو استخدم موقعك.'}
        </P>
        {pin ? (
          <MapPin lat={pin.lat} lon={pin.lng} onPick={(nextLat, nextLng) => setPin({ lat: nextLat, lng: nextLng })} />
        ) : zone ? (
          <MapPin
            lat={zone.center_lat}
            lon={zone.center_lng}
            onPick={(nextLat, nextLng) => setPin({ lat: nextLat, lng: nextLng })}
          />
        ) : (
          <P muted style={text}>بنحمّل الخريطة…</P>
        )}
        <Btn label={t('useMyLocation')} kind="ghost" small busy={locating} onPress={useMyLocation} />
        <Field label="اسم المكان" value={label} onChangeText={setLabel} placeholder="بيت، شغل، محل تاني…" />
        <Field
          label="العنوان"
          value={addressText}
          onChangeText={setAddressText}
          placeholder="الشارع وعلامة قريبة"
        />
        <Btn label="احفظ العنوان" busy={saving} onPress={saveNew} />
      </Card>

      <Tap onPress={() => router.back()}>
        <View style={{ paddingVertical: space.md, alignItems: 'center' }}>
          <Text style={[T.small, text, { color: color.muted, textAlign: 'center' }]}>رجوع</Text>
        </View>
      </Tap>
    </Screen>
  );
}
