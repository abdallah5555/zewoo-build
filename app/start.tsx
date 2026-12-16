import { pickImage as pickImageShared } from '../src/lib/pickImage';
import * as Location from 'expo-location';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { Image, View } from 'react-native';

import { Btn, Card, Field, H1, H2, Loading, Note, P, Screen } from '../src/components/ui';
import { CategoryPicker, DocumentList, VehiclePicker } from '../src/components/Onboarding';
import { MapPin } from '../src/components/MapPin';
import { courierDocs } from '../src/lib/review';
import { NumberConfirm } from '../src/components/NumberConfirm';
import { useAuth } from '../src/lib/auth';
import { useI18n } from '../src/lib/i18n';
import { ltrText } from '../src/lib/format';
import { reported, reportHandled } from '../src/lib/errorReport';
import { readableDbError } from '../src/lib/messages';
import { roleHome } from '../src/lib/roles';
import {
  SHOP_CATEGORIES,
  VEHICLES,
  docLabel,
  markMyDetailsDone,
  myCourierDetails,
  plateLooksOdd,
  myReviewState,
  saveCourierDetails,
  setVehicleType,
  submitApplication,
  type ReviewState,
} from '../src/lib/review';
import { activeZone, createShop, myShops, myShopPrivate, updateShop, uploadShopImage, type Shop, saveShopAddress } from '../src/lib/shops';

/**
 * Signing up happens in four steps against one account: the account is made at
 * step 1, so closing the app and coming back resumes at the step left undone.
 * Nothing is under review until the person submits at step 4.
 */
/** مسودة تسجيل المحل: نص + إحداثيات بس (اللوجو مايتحفظش). */
const SHOP_DRAFT_KEY = 'shop-signup-draft-v1';

export default function StartScreen() {
  const { t, text, ar } = useI18n();
  const { profile, signOut } = useAuth();
  const router = useRouter();

  const [review, setReview] = useState<ReviewState | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [category, setCategory] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [wallet, setWallet] = useState('');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  // الخريطة لازم تكون على الشاشة من الأول. قبل كده كانت بتظهر بس بعد ما
  // الموقع يتقرا، فاللي بيرفض إذن الموقع (وده حال نص المتصفحات) كان بيقف
  // في الخطوة التانية وما يقدرش يخلّص التسجيل خالص. بنفتح على مركز المنطقة
  // وهو يحرّك الدبوس، و«استخدم موقعي» تفضل اختصار للي بيسمح.
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({ lat: 30.0444, lng: 31.2357 });
  useEffect(() => {
    activeZone()
      .then((zone: { center_lat: number; center_lng: number } | null) => {
        if (zone) setMapCenter({ lat: zone.center_lat, lng: zone.center_lng });
      })
      .catch(() => undefined);
  }, []);
  const [logo, setLogo] = useState<string | null>(null);
  const [vehicle, setVehicle] = useState('motorcycle');
  const [model, setModel] = useState('');
  const [plate, setPlate] = useState('');
  const [plateSupported, setPlateSupported] = useState(false);

  const load = useCallback(async () => {
    try {
      const state = await myReviewState();
      setReview(state);
      // الطبّاخة كمان: من غير السطر ده، اللي بتقفل التطبيق في نص التسجيل
      // بترجع تلاقي shop فاضي، فتحاول تعمل المطبخ تاني وتاخد ALREADY_HAS_SHOP
      // في كل محاولة، ومش بتقدر تخلّص التسجيل خالص.
      if (profile?.role === 'shop' || profile?.role === 'cook') {
        const shops = await myShops();
        const mine = shops[0] ?? null;
        setShop(mine);
        if (mine) {
          // العنوان والنقطة ورقم المحفظة من my_shop_private: صف المطبخ العام
          // فيه اسم المنطقة مش الشارع، ورقم المحفظة مش مقروء من الصف خالص
          // (0187). من غير ده، الطبّاخة اللي بترجع تكممّل تسجيلها بتشوف اسم
          // المنطقة في خانة العنوان، والحفظ بيكتبه مكان عنوان بيتها،
          // والمندوب يوصله الحي مش البيت.
          const privRows = await myShopPrivate().catch(() => [] as Awaited<ReturnType<typeof myShopPrivate>>);
          const priv = privRows.find((row) => row.shop_id === mine.id);
          setCategory(mine.category ?? null);
          setName(mine.name ?? '');
          setAddress(priv?.address_text ?? mine.address_text ?? '');
          setWallet(priv?.wallet_number ?? '');
          setLat(priv?.lat ?? null);
          setLng(priv?.lng ?? null);
          setLogo(mine.logo_url ?? null);
        }
      }
      if (profile?.role === 'courier') {
        const details = await myCourierDetails();
        if (details.vehicle_type) setVehicle(details.vehicle_type);
        if (details.vehicle_model) setModel(details.vehicle_model);
        if (details.plate_number) setPlate(details.plate_number);
        setPlateSupported(details.plate_supported);
      }
    } catch (caught) {
      setError(reported('start load', caught));
    } finally {
      setLoading(false);
    }
  }, [profile?.role]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // مسودة الخطوة ٢. قبل «احفظ وكممّل» مفيش أي صف في الداتابيز، فأي reload على
  // شبكة ضعيفة كان بيضيّع الاسم والعنوان ورقم المحفظة كلهم ويرجّعه لخانة فاضية.
  // بنحفظ النصوص والإحداثيات محليًا كل ما حقل يتغير، وبنرجّعها أول ما الشاشة
  // تفتح، وبنمسحها بعد الحفظ الناجح. اللوجو مش هنا عن قصد: اللي بيتختار من
  // الجهاز بيبقى blob مؤقت وبيموت مع الصفحة، فحفظه بيدّي وعد كدّاب.
  useEffect(() => {
    if (shop) return;
    let alive = true;
    AsyncStorage.getItem(SHOP_DRAFT_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const draft = JSON.parse(raw) as {
          category?: string | null;
          name?: string;
          address?: string;
          wallet?: string;
          lat?: number | null;
          lng?: number | null;
        };
        setName((prev) => prev || draft.name || '');
        setAddress((prev) => prev || draft.address || '');
        setWallet((prev) => prev || draft.wallet || '');
        setCategory((prev) => prev ?? draft.category ?? null);
        setLat((prev) => prev ?? draft.lat ?? null);
        setLng((prev) => prev ?? draft.lng ?? null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [shop]);

  useEffect(() => {
    if (shop) return;
    if (!name && !address && !wallet && lat == null) return;
    AsyncStorage.setItem(SHOP_DRAFT_KEY, JSON.stringify({ category, name, address, wallet, lat, lng })).catch(
      () => undefined,
    );
  }, [shop, category, name, address, wallet, lat, lng]);

  if (loading) return <Loading />;
  if (!profile) return <Loading />;
  // المطبخ البيتي بيكمل نفس خطوات المحل: بيانات، ورق، مراجعة.
  const cook = profile.role === 'cook';
  if (profile.role !== 'shop' && profile.role !== 'courier' && !cook) {
    return <Redirect href={roleHome(profile.role) as never} />;
  }
  if (review?.submitted) return <Redirect href={roleHome(profile.role) as never} />;

  const role: 'shop' | 'courier' = profile.role === 'courier' ? 'courier' : 'shop';
  // المطلوب للمندوب بيتحسب من الاختيار اللي على الشاشة، مش من اللي محفوظ في
  // الداتابيز. قبل كده لو اخترت «عجلة» كان السيرفر لسه شايف «موتوسيكل»
  // (vehicle_type ما اتحفظش)، فالشاشة تقول «ناقصك ١١» وتطلب رخص وصور
  // موتوسيكل من مندوب عجلة — يعني مستحيل يخلص. «معنديش» كمان بقت مش
  // بتوقف: صاحبها بيشوفها الأوبس وهي اللي تقرر.
  const courierRequired = role === 'courier' ? courierDocs(vehicle).map((doc) => doc.kind) : null;
  const resolvedKinds = new Set(
    (review?.documents ?? [])
      // مرفوض ومفيش ملف = «معنديش» ⇒ مش بيوقف. رفض على ملف مرفوع لسه بيوقف.
      .filter((doc) => doc.status === 'approved' || doc.status === 'missing' || (doc.status === 'declined' && !doc.path))
      .map((doc) => doc.kind),
  );
  const missing = courierRequired
    ? courierRequired.filter((kind) => !resolvedKinds.has(kind))
    : (review?.missing_documents ?? []);
  const categoryMeta = SHOP_CATEGORIES.find((item) => item.id === category) ?? null;
  const categoryLabel = categoryMeta ? (ar ? categoryMeta.ar : categoryMeta.en) : '—';
  const step = !review?.details_done ? 2 : missing.length > 0 ? 3 : 4;

  async function useMyLocation() {
    setError(null);
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      setError(t('needLocation'));
      return;
    }
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    setLat(position.coords.latitude);
    setLng(position.coords.longitude);
  }


  async function pickLogo() {
    try {
      const picked = await pickImageShared({ quality: 0.7 });
      if (!picked) return;
      setLogo(picked.uri);
    } catch (caught: any) {
      reportHandled('start logo', caught);
      setError(String(caught?.message) === 'PHOTO_ACCESS' ? t('photoAccess') : readableDbError(String(caught?.message ?? '')));
    }
  }

  async function saveShopStep() {
    setError(null);
    if (!cook && !category) return setError(t('pickCategoryFirst'));
    if (name.trim().length < 2) return setError(t('needShopName'));
    if (address.trim().length < 5) return setError(t('needShopAddress'));
    if (lat == null || lng == null) return setError(t('needShopLocation'));
    if (!logo) return setError(t('needLogo'));
    if (wallet.trim().length < 6) return setError(t('needWallet'));
    setBusy(true);
    try {
      let saved = shop;
      if (!saved) {
        saved = await createShop({
          name: name.trim(),
          address_text: address.trim(),
          lat,
          lng,
          wallet_number: wallet.trim(),
        });
      } else {
        // العنوان والنقطة ليهم دالتهم: مطبخ بيتي صفه العام مالوش عنوان،
        // والكتابة المباشرة بترفض بـHOME_KITCHEN_ADDRESS_PRIVATE.
        await saveShopAddress(saved.id, {
          address_text: address.trim(),
          lat: lat as number,
          lng: lng as number,
        });
        await updateShop(saved.id, {
          name: name.trim(),
          wallet_number: wallet.trim(),
        });
      }
      await updateShop(saved.id, { category: cook ? 'home_food' : category });
      // العلم اللي بيقول «الخطوة ٢ خلصت» بيتكتب هنا، قبل رفع اللوجو: اللوجو
      // رحلة شبكة ممكن تفشل، وفشلها لازم يكلف اللوجو بس. لما كان بيتكتب بعدها،
      // المحل كان بيفضل ببياناته كاملة وعلمه فاضي، فالمعالج يرجّعه لنفس الخطوة
      // للأبد — وده اللي حصل لعشر محلات.
      await markMyDetailsDone('shop', saved.id);
      if (logo && !logo.startsWith('http')) {
        const url = await uploadShopImage(saved.id, 'logo', logo);
        await updateShop(saved.id, { logo_url: url });
      }
      await AsyncStorage.removeItem(SHOP_DRAFT_KEY).catch(() => undefined);
      await load();
    } catch (caught) {
      reportHandled('start save shop', caught);
      const message = (caught as Error).message;
      // المحل اتعمل في محاولة فشلت بعد الإنشاء، والحالة المحلية لسه فاضية،
      // فالإعادة بتضرب ALREADY_HAS_SHOP. بنقرا المحل ونكممّل عليه بدل ما
      // نقول لصاحب المحل إن الاسم محجوز وهو مش محجوز.
      if (message.includes('ALREADY_HAS_SHOP')) {
        await load();
        setError('المحل اتعمل خلاص. دوس «احفظ وكممّل» تاني وده هيكممّل من مكانه.');
      } else {
        setError(readableDbError(message));
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveCourierStep() {
    setError(null);
    setBusy(true);
    try {
      // نداء واحد بدل ثلاث PATCHات على جدول محجوب: التلاتة كانوا بيرجعوا 204
      // وبيكتبوا صفر صفوف، فالشاشة كانت بتفضل واقفة على الخطوة 2 للأبد.
      await saveCourierDetails(
        vehicle,
        vehicle === 'motorcycle' ? model : null,
        vehicle === 'motorcycle' ? plate : null,
        vehicle === 'motorcycle' && plateSupported,
      );
      await load();
    } catch (caught) {
      setError(reported('start save courier', caught));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const result = await submitApplication();
      if (!result.ok) {
        setError(t('submitBlocked'));
        await load();
        return;
      }
      router.replace(roleHome(profile?.role ?? 'customer') as never);
    } catch (caught) {
      setError(reported('start submit', caught));
    } finally {
      setBusy(false);
    }
  }

  function docLabelText(kind: string): string {
    return docLabel(kind, ar);
  }

  return (
    <Screen>
      <H1 style={text}>{t('signupTitle')}</H1>
      <P muted style={text}>{t('signupStepOf', { n: String(step) })}</P>
      {error ? <Note tone="danger">{error}</Note> : null}

      {step === 2 && role === 'shop' ? (
        <Card>
          <H2 style={text}>{cook ? 'بيانات المطبخ' : t('stepShopTitle')}</H2>
          <P muted style={text}>
            {cook
              ? 'اسم المطبخ، والعنوان اللي المندوب هيوصله، ورقم المحفظة اللي بتتقبضي عليه. العنوان مش بيظهر لأي حساب تاني.'
              : t('stepShopBody')}
          </P>
          {cook ? (
            <P muted style={text}>مطبخك بيظهر في تصنيف «أكل بيتي» على طول، فمش محتاج تختار نوع محل.</P>
          ) : (
            <CategoryPicker value={category} onChange={setCategory} />
          )}
          <Field label={cook ? 'اسم المطبخ' : t('shopName')} value={name} onChangeText={setName} placeholder="فرن الحاج سيد" />
          <Field
            label={t('addressLabel')}
            value={address}
            onChangeText={setAddress}
            placeholder={t('addressPlaceholder')}
            multiline
          />
          <Field
            label={t('walletInstapay')}
            value={wallet}
            onChangeText={setWallet}
            placeholder="01011111111"
            keyboardType="phone-pad"
          />
          <Btn label={t('useMyLocation')} kind="ghost" small onPress={useMyLocation} />
          <P muted style={text}>
            {lat != null && lng != null
              ? t('locationSet', { coords: `\u2066${lat.toFixed(5)}, ${lng.toFixed(5)}\u2069` })
              : t('locationNotSet')}
          </P>
          {lat == null || lng == null ? (
            <P muted style={text}>أو دوس على الخريطة تحت عند مكان المحل، أو حرّكها لحد ما الدبوس يبقى على الباب.</P>
          ) : null}
          <MapPin
            lat={lat ?? mapCenter.lat}
            lon={lng ?? mapCenter.lng}
            onPick={(nextLat, nextLng) => {
              setLat(nextLat);
              setLng(nextLng);
            }}
          />
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            {logo ? <Image source={{ uri: logo }} style={{ width: 56, height: 56, borderRadius: 14 }} /> : null}
            <View style={{ flex: 1 }}>
              <Btn label={logo ? t('changeLogo') : t('addLogo')} kind="ghost" small onPress={pickLogo} />
            </View>
          </View>
          <Btn label={t('saveAndNext')} busy={busy} onPress={saveShopStep} />
        </Card>
      ) : null}

      {step === 2 ? (
        <NumberConfirm
          phone={profile.phone ?? null}
          confirmed={profile.number_confirmed === true}
          onChanged={load}
        />
      ) : null}

      {step === 2 && role === 'courier' ? (
        <Card>
          <H2 style={text}>{t('stepVehicleTitle')}</H2>
          <P muted style={text}>{t('stepVehicleBody')}</P>
          <VehiclePicker value={vehicle} onChange={setVehicle} />
          {vehicle === 'motorcycle' ? (
            <Field label={t('vehicleModel')} value={model} onChangeText={setModel} placeholder={t('vehicleModelHint')} />
          ) : null}
          {vehicle === 'motorcycle' && plateSupported ? (
            <>
              <Field label={t('plateLabel')} value={plate} onChangeText={setPlate} placeholder={t('plateHint')} />
              {plateLooksOdd(plate) ? <P muted style={text}>{t('plateLooksOdd')}</P> : null}
            </>
          ) : null}
          <Btn label={t('saveAndNext')} busy={busy} onPress={saveCourierStep} />
        </Card>
      ) : null}

      {step === 3 ? (
        <>
          <P muted style={text}>{t('stepDocsLeft', { list: missing.map(docLabelText).join(' · ') })}</P>
          <DocumentList role={role} vehicle={vehicle} homeKitchen={cook} state={review} onChanged={load} />
        </>
      ) : null}

      {step === 4 ? (
        <Card>
          <H2 style={text}>{t('stepReviewTitle')}</H2>
          <P muted style={text}>{t('stepReviewBody')}</P>
          <P style={text}>
            {t('reviewName')}: {profile.full_name ?? '—'}
          </P>
          <P style={text}>
            {t('reviewPhone')}: {ltrText(profile.phone ?? '—')}
          </P>
          {role === 'shop' && !cook ? (
            <P style={text}>
              {t('reviewCategory')}: {categoryLabel}
            </P>
          ) : null}
          {role === 'shop' ? (
            <P style={text}>
              {t('reviewAddress')}: {address || '—'}
            </P>
          ) : null}
          {role === 'shop' ? (
            <P style={text}>
              {t('reviewWallet')}: {wallet || '—'}
            </P>
          ) : null}
          {role === 'courier' ? (
            <P style={text}>
              {t('reviewVehicle')}:{' '}
              {ar
                ? VEHICLES.find((v) => v.id === vehicle)?.ar ?? vehicle
                : VEHICLES.find((v) => v.id === vehicle)?.en ?? vehicle}
            </P>
          ) : null}
          {role === 'courier' && model.trim() ? (
            <P style={text}>{model.trim()}</P>
          ) : null}
          <P muted style={text}>{t('stepReviewNumber')}</P>
          <Btn label={t('submitForReview')} busy={busy} onPress={submit} />
        </Card>
      ) : null}

      {/* مخرج من المعالج: /shop و/profile بيرجّعوا هنا لحد ما التسجيل يخلص،
          فمن غير السطر ده اللي مش عايزة تكممّل النهاردة مالهاش أي طريق —
          ولا تسجيل خروج، وحتى حذف الحساب موجود في /profile اللي مش بتوصله. */}
      <Btn label={t('signOut')} kind="ghost" small onPress={() => signOut()} />
    </Screen>
  );
}
