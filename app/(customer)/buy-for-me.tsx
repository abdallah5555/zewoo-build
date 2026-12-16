import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View
} from 'react-native';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';

import { Btn, Card, Divider, Field, H1, H2, Note, P, Row, Screen } from '../../src/components/ui';
import { MapPin } from '../../src/components/MapPin';
import { useBasket } from '../../src/lib/basket';
import { egp } from '../../src/lib/format';
import { useI18n } from '../../src/lib/i18n';
import { readableDbError } from '../../src/lib/messages';
import { placeBuyForMe, quoteBuyForMe, type BuyForMeItem, type BuyForMeQuote } from '../../src/lib/buyForMe';
import { Text } from '../../src/components/Text';

// مسودة «روح اطلبلي»: اسم المحل وعنوانه وتليفونه ونقطته، والطلبية نفسها
// (اسم الصنف وسعره وكميته)، والملاحظات وطريقة الدفع. دي أغلى شاشة في التطبيق
// على العميل: بيكتب فيها طلب كامل بإيده، وضياعه على reload = طلب مش هيتكرر.
const BUY_FOR_ME_DRAFT_KEY = 'zewoo.buyforme.draft';
type BuyForMeDraft = {
  shopName?: string;
  shopAddress?: string;
  shopPhone?: string;
  shopLat?: number | null;
  shopLng?: number | null;
  lines?: Line[];
  notes?: string;
  payment?: 'cash' | 'wallet';
};

// الشاشة دي للطلب من محل مالوش حساب في التطبيق: العميل بيوصف المحل والطلبية،
// والسيرفر بيحسب أجرة التوصيل + خدمة الشراء (١٥ جنيه) قبل ما يدفع أي حاجة.

type Line = { name: string; price: string; quantity: number };

const EMPTY: Line = { name: '', price: '', quantity: 1 };

export default function BuyForMeScreen() {
  const basket = useBasket();
  const router = useRouter();
  const { text, row } = useI18n();

  const [shopName, setShopName] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [shopLat, setShopLat] = useState<number | null>(null);
  const [shopLng, setShopLng] = useState<number | null>(null);
  const [lines, setLines] = useState<Line[]>([{ ...EMPTY }]);
  const [notes, setNotes] = useState('');
  // A shop with no account here has no transfer number, so cash is the way this
  // one is paid and nothing is forced on the customer.
  const [payment, setPayment] = useState<'cash' | 'wallet'>('cash');
  const [quote, setQuote] = useState<BuyForMeQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lat = basket.address?.lat ?? null;
  // نقطة بداية الخريطة: مكان المحل لو اتحدد، وإلا مكان العميل. الدبوس اللي
  // بيتسجل هو shopLat/shopLng بس، فالعرض من غير ما يحدد حاجة مش بيخدع.

  const lng = basket.address?.lng ?? null;
  const addressText = basket.address?.text ?? '';

  // الخريطة بتفتح على مكان المحل لو اتحدد، وإلا على مكان العميل. المهم إن
  // العرض ده مش بيحدد حاجة: shopLat/shopLng هما اللي بيتسجلوا وقت الدوس/السحب.
  const mapStart =
    shopLat != null && shopLng != null
      ? { lat: shopLat, lng: shopLng }
      : lat != null && lng != null
        ? { lat, lng }
        : null;

  // ترجيع المسودة قبل أي حاجة تانية.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(BUY_FOR_ME_DRAFT_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const draft = JSON.parse(raw) as BuyForMeDraft;
        setShopName((prev) => prev || draft.shopName || '');
        setShopAddress((prev) => prev || draft.shopAddress || '');
        setShopPhone((prev) => prev || draft.shopPhone || '');
        setShopLat((prev) => prev ?? draft.shopLat ?? null);
        setShopLng((prev) => prev ?? draft.shopLng ?? null);
        setNotes((prev) => prev || draft.notes || '');
        if (draft.payment === 'cash' || draft.payment === 'wallet') setPayment((prev) => draft.payment ?? prev);
        const saved = Array.isArray(draft.lines) ? draft.lines : [];
        const clean = saved
          .filter((line) => line && (String(line.name ?? '').trim() || String(line.price ?? '').trim()))
          .map((line) => ({
            name: String(line.name ?? ''),
            price: String(line.price ?? ''),
            quantity: Number.isFinite(Number(line.quantity)) && Number(line.quantity) > 0 ? Number(line.quantity) : 1,
          }));
        if (clean.length) setLines((prev) => (prev.some((line) => line.name.trim() || line.price.trim()) ? prev : clean));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const hasLine = lines.some((line) => line.name.trim() || line.price.trim());
    if (!shopName && !shopAddress && !shopPhone && !notes && shopLat == null && !hasLine) return;
    AsyncStorage.setItem(
      BUY_FOR_ME_DRAFT_KEY,
      JSON.stringify({ shopName, shopAddress, shopPhone, shopLat, shopLng, lines, notes, payment }),
    ).catch(() => undefined);
  }, [shopName, shopAddress, shopPhone, shopLat, shopLng, lines, notes, payment]);

  // أول ما الشاشة تفتح: لو مفيش عنوان محفوظ، ناخد موقع العميل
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
      if (shopLat == null) {
        setShopLat(position.coords.latitude);
        setShopLng(position.coords.longitude);
      }
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    }
  }, [addressText, basket, shopLat]);

  useEffect(() => {
    if (lat == null) useMyLocation();
  }, [lat, useMyLocation]);

  // مصفوفة ثابتة الهوية: من غير useMemo المصفوفة بتتعمل من جديد كل رندر،
  // فـrefreshQuote بيتغير كل رندر، فالإيفكت بينده السعر في حلقة مستمرة.
  const items: BuyForMeItem[] = useMemo(
    () =>
      lines
        .map((line) => ({
          name: line.name.trim(),
          unit_price_cents: Math.round(Number(line.price.replace(',', '.')) * 100),
          quantity: line.quantity,
        }))
        .filter(
          (item) => item.name.length >= 2 && Number.isFinite(item.unit_price_cents) && item.unit_price_cents >= 0,
        ),
    [lines],
  );

  const setLine = (index: number, patch: Partial<Line>) => {
    setLines((current) => current.map((line, at) => (at === index ? { ...line, ...patch } : line)));
  };

  const refreshQuote = useCallback(async () => {
    if (lat == null || lng == null || shopLat == null || shopLng == null) {
      setQuote(null);
      return;
    }
    if (items.length === 0) {
      setQuote(null);
      return;
    }
    try {
      const next = await quoteBuyForMe({
        shopName,
        shopAddress,
        shopPhone,
        shopLat,
        shopLng,
        addressText,
        lat,
        lng,
        notes,
        items,
      });
      setQuote(next);
      if (!next.ok && next.error) setError(readableDbError(next.error));
      else setError(null);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    }
  }, [addressText, items, lat, lng, notes, shopAddress, shopLat, shopLng, shopName, shopPhone]);

  useEffect(() => {
    refreshQuote();
  }, [refreshQuote]);

  const placedRef = useRef(false);
  const submit = async () => {
    // نفس القفل: دوسة واحدة = أوردر واحد.
    if (busy || placedRef.current) return;
    if (lat == null || lng == null) {
      setError('حدد عنوان التوصيل الأول');
      return;
    }
    if (shopLat == null || shopLng == null) {
      setError('حدد مكان المحل على الخريطة الأول — اسحبها وحط الدبوس عليه.');
      return;
    }
    placedRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const order = await placeBuyForMe(
        {
          shopName,
          shopAddress,
          shopPhone,
          shopLat,
          shopLng,
          addressText: addressText.trim() || 'موقعي الحالي',
          lat,
          lng,
          notes,
          items,
        },
        payment,
      );
      await AsyncStorage.removeItem(BUY_FOR_ME_DRAFT_KEY).catch(() => undefined);
      router.replace(`/order/${order.id}`);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const addon = quote?.addon_cents ?? 0;
  const deliveryFee = quote?.delivery_fee_cents ?? 0;

  return (
    <Screen>
      <H1>روح اطلبلي</H1>
      <P muted style={text}>
        المحل مالوش حساب في زيو دليفري؟ اكتب اسمه وعنوانه وطلبيتك، والمندوب هو اللي هيشتري. خدمة الشراء ١٥ جنيه
        بتتضاف على أجرة التوصيل.
      </P>

      {error ? <Note tone="danger">{error}</Note> : null}

      <Card>
        <H2 style={text}>المحل</H2>
        <Field label="اسم المحل" value={shopName} onChangeText={setShopName} placeholder="مطعم الشرق" />
        <Field label="عنوان المحل" value={shopAddress} onChangeText={setShopAddress} placeholder="٥ شارع الجيش، العتبة" />
        <Field
          label="رقم تليفون المحل (لو تعرفه)"
          value={shopPhone}
          onChangeText={setShopPhone}
          placeholder="اختياري"
        />
        {/* الخريطة بتفتح على مكان العميل كبداية، والدبوس هو اللي بيتسجل. الجملة
            القديمة كانت بتطلب منه يروح يقف قدام المحل — وده عكس الفكرة كلها:
            «روح اطلبلي» معمول عشان يبعت حد يشتري وهو قاعد. */}
        <P muted style={text}>
          اسحب الخريطة وحط الدبوس على المحل. مش لازم تكون واقف قصاده — الخريطة بتبدأ من مكانك وتتحرك انت.
        </P>
        {mapStart ? (
          <MapPin
            lat={mapStart.lat}
            lon={mapStart.lng}
            onPick={(nextLat, nextLng) => {
              setShopLat(nextLat);
              setShopLng(nextLng);
            }}
          />
        ) : (
          <Btn label="افتح الخريطة عند مكاني" kind="ghost" onPress={useMyLocation} />
        )}
        {shopLat != null && shopLng != null ? (
          <P muted>
            {`\u2066${shopLat.toFixed(5)}, ${shopLng.toFixed(5)}\u2069`}
          </P>
        ) : null}
      </Card>

      <Card>
        <H2 style={text}>الطلبية</H2>
        {lines.map((line, index) => (
          <View key={index} style={{ gap: 8 }}>
            <Field
              label="الحاجة"
              value={line.name}
              onChangeText={(value) => setLine(index, { name: value })}
              placeholder="٢ فراخ مشوية"
            />
            <View style={[{ gap: 8, alignItems: 'flex-end' }, row]}>
              <View style={{ flex: 1 }}>
                <Field
                  label="السعر (جنيه)"
                  value={line.price}
                  onChangeText={(value) => setLine(index, { price: value })}
                  placeholder="180"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="الكمية"
                  value={String(line.quantity)}
                  onChangeText={(value) => {
                    const next = Number(value.replace(/[^0-9]/g, ''));
                    setLine(index, { quantity: Number.isFinite(next) && next > 0 ? Math.min(next, 99) : 1 });
                  }}
                />
              </View>
            </View>
          </View>
        ))}
        <Btn label="أضف حاجة تانية" kind="ghost" onPress={() => setLines((current) => [...current, { ...EMPTY }])} />
      </Card>

      <Card>
        <H2 style={text}>التوصيل والدفع</H2>
        <Btn label="استخدم موقعي" kind="ghost" small onPress={useMyLocation} />
        <Field
          label="العنوان بالكلام"
          value={addressText === 'موقعي الحالي' ? '' : addressText}
          onChangeText={(value) => {
            if (lat != null && lng != null) basket.setAddress({ text: value, lat, lng });
          }}
          placeholder="٥ شارع الجيزة، الدقي، الدور التالت"
        />
        <Field label="ملاحظة للمندوب" value={notes} onChangeText={setNotes} placeholder="اختياري" />
        <Row label="طريقة الدفع" value="كاش للمندوب" />
        <P muted style={text}>
          المحل ده مش مسجل عندنا ومفيش رقم تحويل ليه، فالمندوب بيشتري كاش وبتدفعه هو والتوصيل عند الباب.
        </P>
      </Card>

      <Card>
        <H2 style={text}>الحساب</H2>
        <Row label="الطلبية" value={egp(quote?.basket_total_cents ?? 0)} />
        <Row label="التوصيل" value={egp(Math.max(0, deliveryFee - addon))} />
        <Row label="خدمة الشراء" value={egp(addon)} />
        <Divider />
        <Row label="الإجمالي" value={egp(quote?.total_cents ?? 0)} strong />
        {/* السعر اللي بيرجع برّه المنطقة أو بأي خطأ مش «لسه بنجهّز»: السبب معروف
            ومكتوب، فلازم يتقال هنا — تحت الإجمالي اللي هو صفر — مش في نوت فوق
            الشاشة بعيدة عن اللي بيستنى الرقم. */}
        {quote && !quote.ok ? (
          <>
            <Note tone="danger">{readableDbError(quote.error ?? 'UNKNOWN')}</Note>
            <Btn label="جرّب تحسب تاني" kind="ghost" onPress={() => { void refreshQuote(); }} />
          </>
        ) : (
          <P muted>
            {quote?.straight_km != null
              ? `${quote.straight_km} كم للمحل`
              : shopLat == null || shopLng == null
                ? 'حدد مكان المحل عشان يظهر السعر'
                : lat == null || lng == null
                  ? 'حدد عنوان التوصيل عشان يظهر السعر'
                  : items.length === 0
                    ? 'ضيف الطلبية عشان يظهر السعر'
                    : 'بنجهّز السعر…'}
          </P>
        )}
      </Card>

      <Btn label={busy ? '...' : 'اطلب'} onPress={submit} disabled={busy || !quote?.ok} />
    </Screen>
  );
}
