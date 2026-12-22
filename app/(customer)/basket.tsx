import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View
} from 'react-native';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';

import { Badge, Btn, Card, Divider, Field, H1, H2, Loading, Note, P, Row, Screen, AppBar } from '../../src/components/ui';
import { NumberConfirm } from '../../src/components/NumberConfirm';
import { MapPin } from '../../src/components/MapPin';
import { OrderDistanceNotice } from '../../src/components/OrderDistanceNotice';
import { useAuth } from '../../src/lib/auth';
import { supabase } from '../../src/lib/supabase';
import { useBasket } from '../../src/lib/basket';
import { activeZone } from '../../src/lib/shops';
import { egp } from '../../src/lib/format';
import { useI18n } from '../../src/lib/i18n';
import { isDroppedConnection, readableDbError } from '../../src/lib/messages';
import { myOrderCount, newAttemptToken, placeOrder, prepCommitment, prepFromLines, quoteOrder, type Quote } from '../../src/lib/orders';
import { numberConfirmed } from '../../src/lib/account';
import { withDeadline } from '../../src/lib/memo';
import { reportHandled, reported } from '../../src/lib/errorReport';
import { deleteAddress, myAddresses, saveAddress, setDefaultAddress, type SavedAddress } from '../../src/lib/addresses';
import { Text } from '../../src/components/Text';

export default function BasketScreen() {
  const basket = useBasket();
  const router = useRouter();
  const { t, text, row, ltr, count } = useI18n();
  const { profile } = useAuth();
  const [numberOk, setNumberOk] = useState(profile?.number_confirmed === true);
  // «طلب واحد قبل تأكيد الرقم»: بنعدّ طلبات العميل من السيرفر، مش من علم
  // محلي. null = لسه بنقرا.
  const [ordersBefore, setOrdersBefore] = useState<number | null>(null);
  const [addressText, setAddressText] = useState(basket.address?.text ?? '');
  const [notes, setNotes] = useState('');
  const [payment, setPayment] = useState<'cash' | 'wallet'>('cash');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [placing, setPlacing] = useState(false);
  // فشل الإرسال: بنفضل واقفين مكاننا، بنقول إنه ما وصلش، وبنعرض زرار يبعت تاني.
  const [sendFailed, setSendFailed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [addressName, setAddressName] = useState('');
  // مركز المنطقة: بنفتح بيه الخريطة لما مفيش موقع، عشان الدبوس يتحط بالإيد.
  const [zoneCenter, setZoneCenter] = useState<{ lat: number; lng: number } | null>(null);
  const CAIRO_CENTER = { lat: 30.0444, lng: 31.2357 };
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [addressBusy, setAddressBusy] = useState<string | null>(null);
  const [addressNote, setAddressNote] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Transfer is offered only when every shop in the basket gave a number to
  // transfer to. Nothing is forced: with a missing number cash is the normal way.
  const canTransfer =
    (quote?.shops ?? []).length > 0 &&
    (quote?.shops ?? []).every((shop) => (shop.wallet_number ?? '').trim().length > 0);

  const lineKey = basket.lines.map((line) => `${line.product_id}:${line.quantity}`).join(',');

  // The number is proven by the webhook, so the screen re-reads it instead of trusting a local flag.
  const recheckNumber = useCallback(async () => {
    if (await numberConfirmed()) setNumberOk(true);
  }, []);

  useEffect(() => {
    if (profile?.number_confirmed) setNumberOk(true);
  }, [profile?.number_confirmed]);

  // القرار بيتاخد من عدد الطلبات اللي على السيرفر. لو القراءة نفسها فشلت
  // بنفترض صفر — السيرفر مش بيمنع طلب أول أصلاً، ومش هنعمل زرار ميت من غير سبب.
  useEffect(() => {
    if (!profile?.id || numberOk) return;
    let alive = true;
    myOrderCount(profile.id).then((count) => {
      if (!alive) return;
      setOrdersBefore(count);
    });
    return () => {
      alive = false;
    };
  }, [profile?.id, numberOk]);
  const shopKey = basket.shopOrder.join(',');
  // النقطة بتاعة نص معيّن. لو النص اتغير، النقطة القديمة مالهاش معنى: بنشيلها
  // وبنطلب موقع جديد، بدل ما الطلب يمشي بنقطة بتاعة عنوان تاني.
  const pointText = useRef<string | null>(null);
  // النص اللي **التطبيق** حطه في خانة العنوان (عنوان محفوظ · «موقعي الحالي» ·
  // دبوس الخريطة). ليه: الخانة بتيجي مليانة بالعنوان القديم، واللي بيكتب
  // عنوانه تاني بيلاقي نفسه بيكمّل عليه — فبقى العنوان «شارع 31شارع 31…»
  // (١٧ طلب في القاعدة). أول حرف بيتكتب بيستبدل النص المطبوع مش يضيف عليه.
  // القيمة الابتدائية كمان «نص التطبيق»: السلة بترجع مليانة بعنوان آخر طلب،
  // ولو سيبناه فاضي كان أول حرف هيكمّل عليه — وده بالظبط اللي كان بيعمل
  // «شارع 31شارع 31» عند كل حفظ.
  const stamped = useRef<string>(basket.address?.text ?? '');
  const lat = basket.address?.lat ?? null;
  useEffect(() => {
    // الخريطة لازم تظهر لكل عميل جديد، حتى لو مفيش موقع وحتى لو قراءة
    // المنطقة فشلت (العميل مش دايماً مسموح له يقرا جدول المناطق). من غير
    // مركز احتياطي، العميل الجديد بيقف قدام شاشة مفيهاش طريقة يحط عنوانه.
    activeZone()
      .then((zone) => {
        setZoneCenter(
          zone ? { lat: zone.center_lat, lng: zone.center_lng } : { lat: CAIRO_CENTER.lat, lng: CAIRO_CENTER.lng },
        );
      })
      .catch(() => setZoneCenter({ lat: CAIRO_CENTER.lat, lng: CAIRO_CENTER.lng }));
  }, []);
  const lng = basket.address?.lng ?? null;

  // Saved addresses load once. If the basket has no address yet, the default
  // one is applied so the fee can be worked out without retyping anything.
  const applyAddress = useCallback(
    (saved: SavedAddress) => {
      setAddressText(saved.address_text);
      stamped.current = saved.address_text;
      setPickedId(saved.id);
      pointText.current = saved.address_text;
      basket.setAddress({ text: saved.address_text, lat: saved.lat, lng: saved.lng });
    },
    [basket],
  );

  useEffect(() => {
    let active = true;
    myAddresses()
      .then((list) => {
        if (!active) return;
        setAddresses(list);
        const fallback = list.find((row) => row.is_default) ?? null;
        if (fallback && !basket.address) applyAddress(fallback);
      })
      .catch(() => {
        /* the list is a convenience; the basket still works without it */
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (basket.shopOrder.length === 0) {
      setQuote(null);
      return;
    }
    if (lat == null || lng == null) {
      setQuote({ ok: false, error: 'ADDRESS_REQUIRED' });
      return;
    }
    let active = true;
    setQuoting(true);
    quoteOrder(
      basket.shopOrder,
      lat,
      lng,
      basket.lines.map((line) => ({ product_id: line.product_id, quantity: line.quantity })),
    )
      .then((result) => {
        if (active) setQuote(result);
      })
      .finally(() => {
        if (active) setQuoting(false);
      });
    return () => {
      active = false;
    };
  }, [shopKey, lineKey, lat, lng]);

  const grouped = useMemo(() => {
    const map = new Map<string, { name: string; lines: typeof basket.lines; subtotal: number }>();
    for (const line of basket.lines) {
      const entry = map.get(line.shop_id) ?? { name: line.shop_name, lines: [], subtotal: 0 };
      entry.lines.push(line);
      entry.subtotal += line.price_cents * line.quantity;
      map.set(line.shop_id, entry);
    }
    return Array.from(map.entries());
  }, [basket.lines]);

  async function useMyLocation() {
    setError(null);
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setError(t('allowLocation'));
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const text = addressText.trim() || t('myCurrentLocation');
      // لازم الخانة تتكتب فيها نفس الكلام اللي الدبوس شايله، وإلا الشخص بيكتب
      // عنوانه بعد كده فيتمسح الدبوس (ده اللي كان بيكسر الطلب).
      setAddressText(text);
      stamped.current = text;
      pointText.current = text;
      basket.setAddress({
        text,
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      });
    } catch (caught) {
      const message = readableDbError((caught as Error).message);
      reportHandled('use current location', caught);
      setError(message);
      setSendFailed(message);
    } finally {
      setLocating(false);
    }
  }

  // Typing an address only reaches the quote once it is applied, so the field
  // applies itself when the person leaves it. That leaves one save button on
  // the screen: the one that keeps the address in their list.
  function applyTypedAddress() {
    const typed = addressText.trim();
    if (typed.length < 5) return;
    // الدبوس اللي اتحدد ما يتمسحش أبداً لما الشخص يكتب أو يعدّل العنوان:
    // بنحدّث النص ونسيب الإحداثيات زي ما هي، والفلوس تفضل محسوبة.
    if (lat == null || lng == null) {
      // لسه مفيش دبوس: بنسيب اللي كتبه في الخانة ونقوله يدوس على الخريطة
      // تحت، بدل ما الخانة تفضل زي ما هي وكأن الكتابة ضاعت.
      setAddressNote(t('typedNeedTap'));
      return;
    }
    pointText.current = typed;
    basket.setAddress({ text: typed, lat, lng });
  }

  async function saveCurrentAddress() {
    const label = addressName.trim();
    if (label.length === 0) {
      setError(t('addressNameNeeded'));
      return;
    }
    if (addressText.trim().length < 5 && (lat == null || lng == null)) {
      setError(t('writeAddress'));
      return;
    }
    if (lat == null || lng == null) {
      setError(t('tapLocation'));
      return;
    }
    setAddressBusy('save');
    setError(null);
    try {
      const id = await saveAddress(label, addressText.trim() || label, lat, lng, addresses.length === 0);
      // بعد الحفظ الخانة بقت شايلة عنوان محفوظ: أي كتابة جديدة تستبدله مش
      // تتلزق فيه (نفس قاعدة أول ما التطبيق يحط نص في الخانة).
      stamped.current = addressText.trim();
      const list = await myAddresses();
      setAddresses(list);
      setPickedId(id);
      setAddressName('');
      setAddressNote(t('addressSaved'));
      basket.setAddress({ text: addressText.trim(), lat, lng });
    } catch (caught) {
      setError(reported('basket set address', caught));
    } finally {
      setAddressBusy(null);
    }
  }

  async function makeDefault(id: string) {
    setAddressBusy(id);
    setError(null);
    try {
      await setDefaultAddress(id);
      setAddresses(await myAddresses());
    } catch (caught) {
      setError(reported('basket load addresses', caught));
    } finally {
      setAddressBusy(null);
    }
  }

  async function removeAddress(id: string) {
    setAddressBusy(id);
    setError(null);
    try {
      await deleteAddress(id);
      const list = await myAddresses();
      setAddresses(list);
      if (pickedId === id) setPickedId(null);
    } catch (caught) {
      setError(reported('basket delete address', caught));
    } finally {
      setAddressBusy(null);
    }
  }

  // توكن واحد للطلب الواحد. مش بنمسحه بعد النجاح: لو نفس الدوسة وصلت
  // مرتين (حدث بيتكرر، أو الحالة اتغيرت والشاشة اتعاد رسمها في نص الطلب)،
  // التانية بترجع نفس التوكن والسيرفر بيرجّع نفس الطلب بدل ما يعمل واحد
  // تاني. بيتصفّر بس لما الشاشة تتقفل بعد ما الطلب يتم.
  const attemptToken = useRef<string | null>(null);
  const placedOrderId = useRef<string | null>(null);
  const inFlight = useRef(false);

  async function submit() {
    // قفل على مستوى الشاشة: أي دوسة تانية والطلب لسه ماشي بتتطنش.
    // القفل بيتحط قبل أي await، وقبل أي setState، عشان دوسة تانية في نفس
    // اللحظة ما تلاقيش الباب مفتوح. والزرار بيتقفل في نفس اللحظة كمان،
    // فالطلب مش بيطلع من المتصفح مرتين أصلاً.
    if (inFlight.current || placedOrderId.current) return;
    // التحقق كله قبل القفل: أي رجوع من هنا ما بيسيبش الزرار مقفول.
    // رقم غير متأكد مبقاش يمنع الطلب: الحد الحقيقي (طلب نشط واحد) في السيرفر
    // في place_order و trigger على orders، مش هنا. الشرط القديم كان بيسدّ
    // الباب على أي عميل جديد ومفيش طريقة يتأكد من التطبيق.
    if (!basket.address) return setError(t('setAddressFirst'));
    if (!quote?.ok) return setError(readableDbError(quote?.error));
    // القفل والزرار بيتقفلوا قبل أول await، فمفيش طلب تاني بيطلع من المتصفح.
    inFlight.current = true;
    setPlacing(true);
    setError(null);
    setSendFailed(null);
    try {
      const clientToken = attemptToken.current ?? newAttemptToken();
      attemptToken.current = clientToken;
      const order = await withDeadline(placeOrder({
        clientToken,
        shopIds: basket.shopOrder,
        lines: basket.lines.map((line) => ({ product_id: line.product_id, quantity: line.quantity })),
        addressText: basket.address.text,
        lat: basket.address.lat,
        lng: basket.address.lng,
        notes: notes.trim() || null,
        paymentMode: payment,
      }), 15000);
      // بنسيب التوكن مكانه لحد ما الشاشة تتقفل، عشان أي دوسة تانية على نفس
      // السلة ترجع نفس الطلب بدل ما تعمل واحد جديد.
      placedOrderId.current = order.id;
      basket.clear();
      router.replace(`/order/${order.id}`);
    } catch (caught) {
      const raw = (caught as Error).message;
      const message = readableDbError(raw);
      reportHandled('confirm order', caught);
      // النت قطع أو السيرفر ما ردّش: نفس جملة المندوب وزرار يبعت تاني،
      // بدل ما الشخص يشوف رسالة ويقعد يخممّن إذا الطلب اتعمل ولا لأ.
      // أي فشل تاني (رفض من السيرفر) بيتقال فوق زي ما هو.
      if (isDroppedConnection(raw)) {
        setError(null);
        setSendFailed(message);
      } else {
        setError(message);
      }
    } finally {
      // لو الطلب اتعمل، القفل بيفضل مقفول لحد ما الشاشة تمشي: مفيش دوسة
      // تانية تعمل طلب تاني في اللحظة اللي بين الرد والانتقال.
      if (!placedOrderId.current) {
        inFlight.current = false;
        setPlacing(false);
      }
    }
  }

  // الهوك ده لازم يفضل فوق أي return: لما السلة تفضى بعد الطلب، الشاشة بترجع
  // بدري، ولو الهوك تحت الـreturn بيتشال من الرندر الجديد وReact بيرمي
  // «Rendered fewer hooks than expected» (خطأ React رقم 300) في أهم دوسة في التطبيق.
  useEffect(() => {
    if (!canTransfer && payment === 'wallet') setPayment('cash');
  }, [canTransfer, payment]);

  if (!basket.ready) return <Loading />;

  if (basket.lines.length === 0) {
    return (
      <Screen>
        <H1 style={text}>{t('basket')}</H1>
        <P muted style={text}>
          {t('basketEmpty')}
        </P>
        <Btn label={t('backToShops')} onPress={() => router.replace('/customer')} />
      </Screen>
    );
  }

  // الرقم مش متأكد وعنده طلب قبل كده: الطلب الواحد المسموح اتستعمل.
  const allowanceUsed = !numberOk && (ordersBefore ?? 0) > 0;
  const canPlace = numberOk || !allowanceUsed;

  const cashTooBig =
    quote?.ok && quote.max_cash_basket_cents != null && (quote.basket_total_cents ?? 0) > quote.max_cash_basket_cents;

  return (
    <Screen
      header={<AppBar title={t('basket')} onBack={() => router.back()} />}
      footer={
        <Btn
          label={
            !canPlace
              ? t('confirmNumberFirst')
              : quote?.ok
                ? `${t('placeOrder')} · ${egp(quote.total_cents)}`
                : t('placeOrder')
          }
          busy={placing}
          disabled={placing || !quote?.ok || !canPlace || (payment === 'cash' && Boolean(cashTooBig))}
          onPress={submit}
        />
      }>
      {error ? <Note tone="danger">{error}</Note> : null}
      {sendFailed ? (
        <Card>
          <P style={text}>{sendFailed}</P>
          <Btn label="ابعت الطلب تاني" onPress={submit} busy={placing} />
          <P muted style={text}>السلة زي ما هي، ومهما دوست تاني مش هيتعمل طلب مكرر.</P>
        </Card>
      ) : null}

      {!numberOk ? (
        <>
          <Note tone={allowanceUsed ? 'danger' : 'warn'}>
            {allowanceUsed ? t('numberUnverifiedUsed') : t('numberUnverifiedOneOrder')}
          </Note>
          <NumberConfirm phone={profile?.phone ?? null} confirmed={false} onChanged={recheckNumber} />
        </>
      ) : null}

      <Card>
        <H2 style={text}>{t('deliveryAddress')}</H2>
        {addresses.length > 0 ? (
          <>
            <P muted style={text}>
              {t('myAddresses')}
            </P>
            <View style={[{ gap: 8, flexWrap: 'wrap' }, row]}>
              {addresses.map((saved) => (
                <Btn
                  key={saved.id}
                  label={saved.is_default ? `${saved.label} · ${t('defaultTag')}` : saved.label}
                  kind={pickedId === saved.id ? 'primary' : 'ghost'}
                  small
                  onPress={() => {
                    applyAddress(saved);
                    setAddressNote(null);
                  }}
                />
              ))}
            </View>
            {pickedId ? (
              <View style={[{ gap: 8 }, row]}>
                <View style={{ flex: 1 }}>
                  <Btn
                    label={t('makeDefaultAddress')}
                    kind="ghost"
                    small
                    busy={addressBusy === pickedId}
                    onPress={() => makeDefault(pickedId)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Btn
                    label={confirmDeleteId === pickedId ? t('deleteAddressConfirm') : t('deleteAddressBtn')}
                    kind={confirmDeleteId === pickedId ? 'danger' : 'ghost'}
                    small
                    busy={addressBusy === pickedId}
                    onPress={() => {
                      if (confirmDeleteId === pickedId) {
                        setConfirmDeleteId(null);
                        removeAddress(pickedId);
                      } else {
                        setConfirmDeleteId(pickedId);
                      }
                    }}
                  />
                </View>
              </View>
            ) : null}
          </>
        ) : null}
        {addressNote ? <Note tone="ok">{addressNote}</Note> : null}
        <Field
          label={t('whereTo')}
          value={addressText}
          onChangeText={(next) => {
            // الخانة بتيجي مليانة بنص التطبيق حطه (عنوان محفوظ · «موقعي الحالي» ·
            // دبوس). أول حرف اللي بيكتبه الشخص **بيستبدله** بدل ما يتلزق فيه —
            // ده اللي كان بيعمل «شارع 31شارع 31…» عند كل حفظ.
            const auto = stamped.current;
            if (auto && addressText === auto && next !== auto && next.startsWith(auto)) {
              setAddressText(next.slice(auto.length).replace(/^\s+/, ''));
              stamped.current = '';
              return;
            }
            stamped.current = '';
            setAddressText(next);
          }}
          onBlur={applyTypedAddress}
          placeholder={t('addressPlaceholder')}
          multiline
          numberOfLines={4}
        />
        <P muted style={ltr}>
          {lat != null && lng != null
            ? t('pinnedAt', { coords: `\u2066${lat.toFixed(5)}, ${lng.toFixed(5)}\u2069` })
            : t('noPin')}
        </P>
        {lat == null || lng == null ? (
          zoneCenter ? (
            <>
              <P muted style={text}>
                مش لاقيين موقعك؟ حرّك الخريطة أو دوس على المكان اللي إنت فيه، والدبوس هيثبت هناك.
              </P>
              <MapPin
                lat={zoneCenter.lat}
                lon={zoneCenter.lng}
                onPick={(nextLat, nextLng) => {
                  const text = addressText.trim() || t('myCurrentLocation');
                  setAddressText(text);
                  stamped.current = text;
                  pointText.current = text;
                  basket.setAddress({ text, lat: nextLat, lng: nextLng });
                }}
              />
            </>
          ) : null
        ) : null}
        {lat != null && lng != null ? (
          <>
            <P muted style={text}>حرّك الخريطة لحد ما الدبوس يبقى على بابك، أو دوس «استخدم موقعي» وانت واقف هناك.</P>
            <MapPin
              lat={lat}
              lon={lng}
              onPick={(nextLat, nextLng) => {
                basket.setAddress({
                  text: addressText.trim() || 'موقعي الحالي',
                  lat: nextLat,
                  lng: nextLng,
                });
              }}
            />
          </>
        ) : null}
        <Btn label={t('useMyLocation')} kind="ghost" small busy={locating} onPress={useMyLocation} />
        <Field
          label={t('addressName')}
          value={addressName}
          onChangeText={setAddressName}
          placeholder={t('addressNameHint')}
        />
        <Btn
          label={t('saveThisAddress')}
          kind="ghost"
          small
          busy={addressBusy === 'save'}
          onPress={saveCurrentAddress}
        />
        <Field label={t('noteForCourier')} value={notes} onChangeText={setNotes} placeholder={t('optional')} />
      </Card>

      {grouped.map(([shopId, group]) => (
        <Card key={shopId}>
          <View style={[row, { justifyContent: 'space-between', alignItems: 'center' }]}>
            <H2 style={text}>{group.name}</H2>
            <Btn label={t('remove')} kind="ghost" small onPress={() => basket.removeShop(shopId)} />
          </View>
          <Divider />
          {group.lines.map((line) => (
            <View key={line.product_id} style={[row, { alignItems: 'center', gap: 10 }]}>
              <Text style={[text, { flex: 1, fontSize: 15 }]} numberOfLines={2}>
                {line.name}
              </Text>
              <Btn
                label="−"
                kind="ghost"
                small
                onPress={() => basket.setQuantity(line.product_id, line.quantity - 1)}
              />
              <Text style={{ minWidth: 24, textAlign: 'center', fontSize: 16, fontWeight: '600' }}>
                {line.quantity}
              </Text>
              <Btn
                label="+"
                kind="ghost"
                small
                onPress={() => basket.setQuantity(line.product_id, line.quantity + 1)}
              />
            </View>
          ))}
          <Divider />
          <Row label={t('shopSubtotal')} value={egp(group.subtotal)} strong />
        </Card>
      ))}

      <Card>
        <H2 style={text}>{t('deliveryFee')}</H2>
        {quoting ? (
          <P muted style={text}>
            {t('workingFee')}
          </P>
        ) : null}
        {quote && !quote.ok ? <Note>{readableDbError(quote.error)}</Note> : null}
        {quote?.ok ? (() => {
          // كل السطور من غير تحضير = مفيش وعد تحضير (بائع حاجات مثلًا)،
          // فما نرجعش لرقم السيرفر ونكتب «التحضير ٣٠ دقيقة» على حاجة.
          const anyPrep = basket.lines.some((line) => Number(line.prep_minutes ?? 0) > 0);
          const prep = prepFromLines(basket.lines) ?? (anyPrep ? prepCommitment(quote) : null);
          return (
          <>
            <Row label={t('shopsInBasket')} value={String(quote.shops_count)} />
            <Row
              label={t('route')}
              value={`${t('straightKm', { n: quote.straight_km ?? 0 })} · ${t('chargedKm', {
                n: quote.chargeable_km ?? 0,
              })}`}
            />
            <Row label={t('itemsLabel')} value={egp(quote.basket_total_cents)} />
            <Row label={t('delivery')} value={egp(quote.delivery_fee_cents)} />
            <Divider />
            <Row label={t('total')} value={egp(quote.total_cents)} strong />
            {prep && prep.minutes > 0 ? (
              // التحضير هو الوعد، وبيتقري لوحده. الطريق مالوش رقم هنا قبل ما
              // يبقى في مندوب ماسك الطلب، ومجموع الاتنين ما بيتكتبش أبداً.
              <>
                <Row label={t('prepRow')} value={t('prepValue', { n: String(prep.minutes) })} />
                {prep.shopName ? <P muted style={text}>{t('prepSlowest', { shop: prep.shopName })}</P> : null}
              </>
            ) : null}
            <P muted style={text}>
              {t('feeNote')}
            </P>
          </>
          );
        })() : null}
      </Card>

      <Card>
        <H2 style={text}>{t('payment')}</H2>
        <View style={[{ gap: 8 }, row]}>
          <View style={{ flex: 1 }}>
            <Btn
              label={t('cash')}
              kind={payment === 'cash' ? 'primary' : 'ghost'}
              small
              onPress={() => setPayment('cash')}
            />
          </View>
          {canTransfer ? (
            <View style={{ flex: 1 }}>
              <Btn
                label={t('walletTransfer')}
                kind={payment === 'wallet' ? 'primary' : 'ghost'}
                small
                onPress={() => setPayment('wallet')}
              />
            </View>
          ) : null}
        </View>
        {!canTransfer ? <P muted style={text}>{t('noTransferNumber')}</P> : null}
        {payment === 'cash' ? (
          <P muted style={text}>
            {t('cashNote')}
          </P>
        ) : null}
        {payment === 'wallet' ? (
          <P muted style={text}>
            {t('walletNote')}
          </P>
        ) : null}
        {quote?.ok ? (
          <P muted style={text}>
            {t('deliveryCashToCourier', { amount: egp(quote.delivery_fee_cents) })}
          </P>
        ) : null}
        {cashTooBig ? (
          <Note tone="danger">{t('cashLimitNote', { amount: egp(quote?.max_cash_basket_cents) })}</Note>
        ) : null}
      </Card>

      <Badge
        label={`${count('items', basket.count)} · ${count('shops', basket.shopCount)}`}
      />
      {/* تحذير المسافة قبل زرار الدفع على طول. بيرجع null لو المسافة أقل من ٧ كم. */}
      <OrderDistanceNotice distanceKm={quote?.straight_km} />
    </Screen>
  );
}
