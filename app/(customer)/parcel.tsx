import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState, useRef } from 'react';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';

import { Btn, Card, Divider, Field, H1, H2, Note, P, Row, Screen } from '../../src/components/ui';
import { MapPin } from '../../src/components/MapPin';
import { useBasket } from '../../src/lib/basket';
import { egp } from '../../src/lib/format';
import { useI18n } from '../../src/lib/i18n';
import { reportHandled } from '../../src/lib/errorReport';
import { readableDbError } from '../../src/lib/messages';
import { placeParcel, quoteParcel, type ParcelQuote } from '../../src/lib/parcel';

// مسودة «وصلي»: اسم المكان وعنوان الاستلام والوصف والملاحظات ونقطة الاستلام.
// عنوان التسليم أصلاً في السلة ومحفوظ، فمش هنا. من غير المسودة، أي reload على
// شبكة ضعيفة بيضيّع الطلب اللي العميل بيكتبه بيده.
const PARCEL_DRAFT_KEY = 'zewoo.parcel.draft';
type ParcelDraft = {
  label?: string;
  pickupAddress?: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  description?: string;
  notes?: string;
};

// "وصلي": طرد من نقطة استلام لعنوان. المندوب بيصوّر الطرد ويكد إنه مطابق
// قبل ما يبدأ، وكود التسليم بيتقال في المحادثة.

export default function ParcelScreen() {
  const basket = useBasket();
  const router = useRouter();
  const { text } = useI18n();

  const [label, setLabel] = useState('');
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupLat, setPickupLat] = useState<number | null>(null);
  const [pickupLng, setPickupLng] = useState<number | null>(null);
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [quote, setQuote] = useState<ParcelQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const placedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const lat = basket.address?.lat ?? null;
  const lng = basket.address?.lng ?? null;
  const addressText = basket.address?.text ?? '';

  // ترجيع المسودة قبل أي حاجة تانية، عشان «استخدم موقعي» يلاقي نقطة استلام
  // محفوظة وميكتبهاش فوقها.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(PARCEL_DRAFT_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const draft = JSON.parse(raw) as ParcelDraft;
        setLabel((prev) => prev || draft.label || '');
        setPickupAddress((prev) => prev || draft.pickupAddress || '');
        setDescription((prev) => prev || draft.description || '');
        setNotes((prev) => prev || draft.notes || '');
        setPickupLat((prev) => prev ?? draft.pickupLat ?? null);
        setPickupLng((prev) => prev ?? draft.pickupLng ?? null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!label && !pickupAddress && !description && !notes && pickupLat == null) return;
    AsyncStorage.setItem(
      PARCEL_DRAFT_KEY,
      JSON.stringify({ label, pickupAddress, pickupLat, pickupLng, description, notes }),
    ).catch(() => undefined);
  }, [label, pickupAddress, pickupLat, pickupLng, description, notes]);

  const useMyLocation = useCallback(async () => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) return;
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      basket.setAddress({
        text: addressText || 'موقعي الحالي',
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      });
      if (pickupLat == null) {
        setPickupLat(position.coords.latitude);
        setPickupLng(position.coords.longitude);
      }
    } catch (caught) {
      reportHandled('parcel pickup location', caught);
      setError(readableDbError((caught as Error).message));
    }
  }, [addressText, basket, pickupLat]);

  useEffect(() => {
    if (lat == null) useMyLocation();
  }, [lat, useMyLocation]);

  const refreshQuote = useCallback(async () => {
    if (lat == null || lng == null || pickupLat == null || pickupLng == null) {
      setQuote(null);
      return;
    }
    try {
      const next = await quoteParcel(pickupLat, pickupLng, lat, lng);
      setQuote(next);
      setError(next.ok ? null : readableDbError(next.error ?? 'UNKNOWN'));
    } catch (caught) {
      reportHandled('parcel quote', caught);
      setError(readableDbError((caught as Error).message));
    }
  }, [lat, lng, pickupLat, pickupLng]);

  useEffect(() => {
    refreshQuote();
  }, [refreshQuote]);

  const submit = async () => {
    if (lat == null || lng == null) {
      setError('حدد عنوان التسليم الأول');
      return;
    }
    if (pickupLat == null || pickupLng == null) {
      setError('حدد مكان الاستلام: دوس «استخدم موقعي» وانت واقف هناك.');
      return;
    }
    // قفل: دوسة واحدة = أوردر واحد، حتى لو الحدث وصل مرتين أو الشاشة اتعاد
    // رسمها في نص الطلب. الطرد مالوش توكن في السيرفر، فالقفل هنا هو الحماية.
    if (busy || placedRef.current) return;
    placedRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const order = await placeParcel({
        label,
        pickupAddress,
        pickupLat,
        pickupLng,
        description,
        addressText: addressText.trim() || 'موقعي الحالي',
        lat,
        lng,
        notes,
      });
      await AsyncStorage.removeItem(PARCEL_DRAFT_KEY).catch(() => undefined);
      router.replace(`/order/${order.id}`);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <H1>وصلي</H1>
      <P muted style={text}>
        ابعت أي حاجة من مكان لمكان. المندوب بياخد صورة للطرد عند الاستلام ويكد إنه مطابق للوصف قبل ما يتحرك،
        وكود التسليم بتقوله في المحادثة. أجرة التوصيل كاش للمندوب عند التسليم.
      </P>

      {error ? <Note tone="danger">{error}</Note> : null}

      <Card>
        <H2 style={text}>الاستلام منين</H2>
        <Field label="اسم المكان أو الشخص" value={label} onChangeText={setLabel} placeholder="بيت أحمد - الدور التالت" />
        <Field label="عنوان الاستلام" value={pickupAddress} onChangeText={setPickupAddress} placeholder="١٢ شارع الجيش، العتبة" />
        <P muted style={text}>
          دوس «استخدم موقعي» وانت واقف عند مكان الاستلام، والنقطة اللي هتتاخد هي مكانك ساعتها.
        </P>
        {pickupLat != null && pickupLng != null ? (
          <MapPin
            lat={pickupLat}
            lon={pickupLng}
            onPick={(nextLat, nextLng) => {
              setPickupLat(nextLat);
              setPickupLng(nextLng);
            }}
          />
        ) : (
          <Btn label="حدد مكان الاستلام من موقعي" kind="ghost" onPress={useMyLocation} />
        )}
      </Card>

      <Card>
        <H2 style={text}>الطرد</H2>
        <Field
          label="وصف الطرد"
          value={description}
          onChangeText={setDescription}
          placeholder="شنطة سودة فيها لابتوب، مقفولة بقفل صغير"
        />
        <P muted style={text}>
          الوصف ده اللي المندوب هيقارنه بالطرد. الحاجات الممنوعة بترفض وبيتسجل السبب، والمسؤولية على الراسل.
        </P>
      </Card>

      <Card>
        <H2 style={text}>التسليم فين</H2>
        <Btn label="استخدم موقعي" kind="ghost" small onPress={useMyLocation} />
        <Field
          label="العنوان بالكلام"
          value={addressText === 'موقعي الحالي' ? '' : addressText}
          onChangeText={(value) => {
            if (lat != null && lng != null) basket.setAddress({ text: value, lat, lng });
          }}
          placeholder="١٢ شارع مصطفى النحاس، مدينة نصر، الدور الرابع"
        />
        <Field label="ملاحظة للمندوب" value={notes} onChangeText={setNotes} placeholder="اختياري" />
      </Card>

      <Card>
        <H2 style={text}>الحساب</H2>
        <Row label="التوصيل" value={egp(quote?.delivery_fee_cents ?? 0)} />
        <Divider />
        <Row label="الإجمالي" value={egp(quote?.total_cents ?? 0)} strong />
        <P muted>
          {quote?.straight_km != null ? `${quote.straight_km} كم للمشوار` : 'حدد مكان الاستلام عشان يظهر السعر'}
        </P>
      </Card>

      <Btn label={busy ? '...' : 'ابعت الطرد'} onPress={submit} disabled={busy || !quote?.ok} />
    </Screen>
  );
}
