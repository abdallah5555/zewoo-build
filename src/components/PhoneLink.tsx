import * as Linking from 'expo-linking';
import { color } from '../design/tokens';
import {
  Pressable,
  View
} from 'react-native';

import { Btn } from './ui';
import { Text } from './Text';

const numberStyle = {
  writingDirection: 'ltr' as const,
  textAlign: 'right' as const,
  color: color.ink,
  fontWeight: '700' as const,
  fontSize: 16,
  textDecorationLine: 'underline' as const,
};

const labelStyle = { color: color.ink2, fontSize: 14 };

/**
 * A phone number you can tap to call. On a phone the number opens the dialler,
 * which is how shops and couriers actually reach each other at the door.
 * Nothing renders when there is no number to call.
 */
export function PhoneLink({ phone, label }: { phone?: string | null; label?: string }) {
  if (!phone) return null;
  const dialable = phone.replace(/[^\d+]/g, '');
  return (
    <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      {label ? <Text style={labelStyle}>{label}</Text> : null}
      <Pressable hitSlop={10} onPress={() => Linking.openURL(`tel:${dialable}`)}>
        <Text style={numberStyle}>{phone}</Text>
      </Pressable>
    </View>
  );
}

/** Opens the phone's maps app on the dropoff, ready to navigate. */
export function DirectionsLink({ lat, lng, label }: { lat: number; lng: number; label: string }) {
  return (
    <Pressable
      hitSlop={10}
      onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`)}>
      <Text style={[numberStyle, { textAlign: 'right', writingDirection: 'rtl', fontSize: 15 }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * The two things a courier needs on every stop, at the top of the card: open the
 * exact point in Google Maps, and call the person there. Both are one tap.
 */
export function StopActions({
  lat,
  lng,
  phone,
  label = 'افتح الموقع',
}: {
  lat?: number | null;
  lng?: number | null;
  phone?: string | null;
  label?: string;
}) {
  const dialable = (phone ?? '').replace(/[^\d+]/g, '');
  const hasPoint = lat != null && lng != null;
  return (
    <View style={{ flexDirection: 'row-reverse', gap: 8, marginBottom: 8 }}>
      <View style={{ flex: 1 }}>
        <Btn
          label={label}
          small
          disabled={!hasPoint}
          onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`)}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Btn
          label="اتصل"
          small
          kind="ghost"
          disabled={dialable.length === 0}
          onPress={() => Linking.openURL(`tel:${dialable}`)}
        />
      </View>
    </View>
  );
}
