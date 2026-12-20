import { color } from '../../src/design/tokens';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { pickImage as pickImageShared } from '../../src/lib/pickImage';
import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';

import { Btn, Card, Field, H1, Loading, Note, P, Screen } from '../../src/components/ui';
import { HelpLink } from '../../src/components/HelpLink';
import { CategoryPicker, DocumentList, ReviewStatus } from '../../src/components/Onboarding';
import { MapPin } from '../../src/components/MapPin';
import { useAuth } from '../../src/lib/auth';
import { useI18n } from '../../src/lib/i18n';
import { activeZone, myShopPrivate, saveShopAddress } from '../../src/lib/shops';
import { myReviewState, setShopCategory, type ReviewState } from '../../src/lib/review';
import { reported, reportHandled } from '../../src/lib/errorReport';
import { readableDbError } from '../../src/lib/messages';
import { createShop, myShops, updateShop, uploadShopImage, type Shop } from '../../src/lib/shops';
import { SHOP_CATEGORIES } from '../../src/lib/review';

/**
 * مسودة تسجيل المحل. الشاشة دي هي اللي المحل بيدخل منها فعلاً (`/setup`)، وأي
 * reload على شبكة ضعيفة كان بيرجّعه لخانات فاضية لأن مفيش صف في الداتابيز قبل
 * «احفظ». بنحفظ النصوص والإحداثيات محليًا كل ما حقل يتغير، وبنرجّعها أول ما
 * الشاشة تفتح، وبنمسحها بعد الحفظ الناجح. اللوجو مش هنا عن قصد: اللي بيتختار
 * من الجهاز بيبقى blob مؤقت وبيموت مع الصفحة، فحفظه بيدّي وعد كدّاب.
 */
const SHOP_DRAFT_KEY = 'shop-signup-draft-v1';
type ShopDraft = {
  category?: string | null;
  customCategory?: string;
  name?: string;
  phone?: string;
  address?: string;
  prep?: string;
  wallet?: string;
  external?: string;
  lat?: number | null;
  lng?: number | null;
};

export default function ShopSetup() {
  const router = useRouter();
  const { t, text, ltr } = useI18n();
  const { profile } = useAuth();
  const [shop, setShop] = useState<Shop | null>(null);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [customCategory, setCustomCategory] = useState('');
  const [loading, setLoading] = useState(true);
  // الدور وحده كفاية قبل ما الصف يتعمل: الطبّاخة اللي بتسجّل دلوقتي مش محلة،
  // فالشاشة ماينفعش تقولها «افتح محلك» وتستنى لحد ما تحفظ عشان تعرف إنها مطبخ.
  const homeKitchen = shop?.seller_kind === 'home_kitchen' || profile?.role === 'cook';
  // «حاجات من البيت»: مش بيطبخ، فمفيش «وقت تحضير» ولا كلام عن مطبخ.
  const goods = shop?.seller_kind === 'home_goods' || profile?.role === 'home_goods';
  const [saving, setSaving] = useState(false);
  // موافقة البايتة على النسبة، لازم تتعلم قبل ما المطبخ يتفتح.
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [prep, setPrep] = useState('15');
  const [wallet, setWallet] = useState('');
  // رقم المحفظة بقى مش مقروء من صف المحل (0180)، فالخانة بتفتح فاضية. لو
  // حفظناها فاضية بنمسح الرقم المخزّن، فبنبعته بس لو المستخدم كتب فيه.
  const [walletTouched, setWalletTouched] = useState(false);
  const [external, setExternal] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [pendingLogo, setPendingLogo] = useState<string | null>(null);
  // الخريطة لازم تظهر قبل ما يبقى فيه موقع: لو الموبايل رفض الإذن أو المتصفح
  // مش بيسمح بالموقع، صاحب المحل ما يقدرش يخلّص التسجيل خالص. بنفتح على مركز
  // المنطقة وهو يحرّك الدبوس أو يدوس على مكانه، و«استخدم موقعي» تفضل اختصار.
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({ lat: 30.0444, lng: 31.2357 });
  useEffect(() => {
    activeZone()
      .then((zone: { center_lat: number; center_lng: number } | null) => {
        if (zone) setMapCenter({ lat: zone.center_lat, lng: zone.center_lng });
      })
      .catch(() => undefined);
  }, []);  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const shops = await myShops();
      const mine = shops[0] ?? null;
      setShop(mine);
      // الفئة بتتكتب من صف المحل بس لو فيه صف. لو مفيش، سيبها في حالها: المسودة
      // بترجّعها في نفس اللحظة، و`load` بيخلص بعدها فكان بيمسحها ويرجّع «مفيش
      // فئة» — الشاشة كانت بتفتح والفئة اللي اختارها ضايعة.
      if (mine) setCategory(mine.category ?? null);
      if (mine?.category && !SHOP_CATEGORIES.some((c) => c.id === mine.category)) {
        setCategory('other');
        setCustomCategory(mine.category);
      }
      setReview(await myReviewState());
      if (mine) {
        // العنوان والنقطة من دالة المحل الخاصة. قبل 0175 الدالة مش موجودة،
        // فبنرجع للي في صف المحل بدل ما الشاشة تفضل فاضية.
        const privRows = await myShopPrivate().catch(() => [] as Awaited<ReturnType<typeof myShopPrivate>>);
        const priv = privRows.find((row) => row.shop_id === mine.id);
        setName(mine.name);
        setPhone(priv?.phone ?? mine.phone ?? '');
        setAddress(priv?.address_text ?? mine.address_text ?? '');
        setPrep(String(mine.prep_minutes));
        // 0181 رجّع رقم المحفظة في my_shop_private، لأن 0180 سحبتها من صف
        // المحل. الطبّاخة لازم تشوف الرقم اللي بتتقبض عليه.
        setWallet(priv?.wallet_number ?? mine.wallet_number ?? '');
        setExternal(mine.external_url ?? '');
        setLogoUrl(mine.logo_url);
        setLat(priv?.lat ?? mine.lat ?? null);
        setLng(priv?.lng ?? mine.lng ?? null);
      }
    } catch (caught) {
      setError(reported('shop setup load', caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    if (shop) return;
    let alive = true;
    AsyncStorage.getItem(SHOP_DRAFT_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const draft = JSON.parse(raw) as ShopDraft;
        setName((prev) => prev || draft.name || '');
        setPhone((prev) => prev || draft.phone || '');
        setAddress((prev) => prev || draft.address || '');
        setExternal((prev) => prev || draft.external || '');
        setCustomCategory((prev) => prev || draft.customCategory || '');
        setCategory((prev) => prev ?? draft.category ?? null);
        setLat((prev) => prev ?? draft.lat ?? null);
        setLng((prev) => prev ?? draft.lng ?? null);
        if (draft.prep) setPrep((prev) => (prev === '15' ? draft.prep as string : prev));
        // رقم المحفظة مخزّن كـ«مالمسش» عشان الحفظ ميمسحش رقم قديم؛ لما نرجّعه
        // من المسودة لازم نعتبره متلمس وإلا الحفظ هيعديه ويرجع فاضي.
        if (draft.wallet) {
          setWallet((prev) => prev || draft.wallet || '');
          setWalletTouched(true);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [shop]);

  useEffect(() => {
    if (shop) return;
    if (!name && !phone && !address && !wallet && !category && lat == null) return;
    AsyncStorage.setItem(
      SHOP_DRAFT_KEY,
      JSON.stringify({ category, customCategory, name, phone, address, prep, wallet, external, lat, lng }),
    ).catch(() => undefined);
  }, [shop, category, customCategory, name, phone, address, prep, wallet, external, lat, lng]);

  async function pickLogo() {
    let uri: string | null = null;
    try {
      const chosen = await pickImageShared({ aspect: [1, 1], quality: 0.6 });
      uri = chosen ? chosen.uri : null;
    } catch (caught: any) {
      reportHandled('shop setup logo', caught);
      if (String(caught?.message) === 'PHOTO_ACCESS') setError(t('photoAccess'));
      else setError(readableDbError(String(caught?.message ?? '')));
      return;
    }
    if (!uri) return;
    if (!shop) {
      setPendingLogo(uri);
      setLogoUrl(uri);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const url = await uploadShopImage(shop.id, 'logo', uri);
      await updateShop(shop.id, { logo_url: url });
      setLogoUrl(url);
      setNotice(t('logoSaved'));
    } catch (caught) {
      setError(reported('shop setup save logo', caught));
    } finally {
      setSaving(false);
    }
  }

  async function useMyLocation() {
    setError(null);
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      setError(t('allowLocation'));
      return;
    }
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    setLat(position.coords.latitude);
    setLng(position.coords.longitude);
    setNotice(t('locationFromPhone'));
  }

  async function save() {
    setError(null);
    setNotice(null);
    if (name.trim().length < 2) return setError(homeKitchen ? 'اكتب اسم المطبخ.' : t('needShopName'));
    if (address.trim().length < 5) return setError(t('needShopAddress'));
    if (lat == null || lng == null) return setError(t('needShopLocation'));
    setSaving(true);
    try {
      const minutes = Number(prep.replace(/[^0-9]/g, '')) || 15;
      if (shop) {
        // العنوان والنقطة والتليفون ليهم دالتهم: مطبخ بيتي ما ينفعش يتكتب
        // عنوانه في الصف العام، والقاعدة بترفضه. الباقي بيتكتب عادي.
        await saveShopAddress(shop.id, {
          address_text: address.trim(),
          lat: lat as number,
          lng: lng as number,
          phone: phone.trim() || null,
        });
        await updateShop(shop.id, {
          name: name.trim(),
          prep_minutes: Math.min(240, Math.max(0, minutes)),
          ...(walletTouched ? { wallet_number: wallet.trim() || null } : {}),
          external_url: external.trim() || null,
        });
        // الفئة كانت بتتحفظ بس لحظة ما الخانة تفقد التركيز، فالنص الحر لمحل
        // موجود كان بيضيع والزرار يقول «اتحفظ». دلوقتي الحفظ بياخد الفئة معاه.
        const finalCategory = homeKitchen ? 'home_food' : category === 'other' ? customCategory.trim() : category;
        if (finalCategory) await setShopCategory(shop.id, finalCategory);
        setNotice(t('shopPageSaved'));
        await AsyncStorage.removeItem(SHOP_DRAFT_KEY).catch(() => undefined);
        await load();
      } else {
        // الفئة لازم تتكتب مع أول إنشاء. الشاشة كانت بتسمح باختيارها قبل ما
        // المحل يتعمل، وبعدين ترميه: الصف بيتولد بـcategory فاضي، والأوبس
        // مش بيقدر يوافق عليه أبداً (needsCategory في الكارت)، ومحدش بيقول
        // للمحل إنه لازم يرجع يختار.
        const chosenCategory = homeKitchen ? 'home_food' : category === 'other' ? customCategory.trim() : category;
        if (!chosenCategory) return setError('اختار المحل بيعمل إيه الأول (فئة المحل).');
        const created = await createShop({
          name: name.trim(),
          address_text: address.trim(),
          lat,
          lng,
          phone: phone.trim() || null,
          prep_minutes: Math.min(240, Math.max(0, minutes)),
          wallet_number: wallet.trim() || null,
          external_url: external.trim() || null,
        });
        await setShopCategory(created.id, chosenCategory);
        if (pendingLogo) {
          const url = await uploadShopImage(created.id, 'logo', pendingLogo);
          await updateShop(created.id, { logo_url: url });
          setPendingLogo(null);
        }
        setShop(created);
        setNotice(t('shopCreatedNext'));
        await AsyncStorage.removeItem(SHOP_DRAFT_KEY).catch(() => undefined);
      }
    } catch (caught) {
      setError(reported('shop setup save details', caught));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Loading />;

  return (
    <Screen>
      {/* مطبخ بيتي مش محل: العنوان اللي كان بيقول «صفحة المحل» كان بيقولها
          لحد ما هي بتطبخ في بيتها. */}
      <H1 style={text}>
        {shop
          ? homeKitchen
            ? t('kitchenPage')
            : goods
              ? 'صفحة الحاجات'
              : t('shopPage')
          : homeKitchen
            ? 'افتح مطبخك'
            : goods
              ? 'افتح صفحتك'
              : t('openYourShop')}
      </H1>
      <P muted style={text}>{homeKitchen ? t('kitchenPageIntro') : t('shopPageIntro')}</P>
      <ReviewStatus state={review} role="shop" homeKitchen={homeKitchen} />
      {error ? <Note tone="danger">{error}</Note> : null}
      {notice ? <Note tone="ok">{notice}</Note> : null}

      <Card>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          {logoUrl ? (
            <Image source={{ uri: logoUrl }} style={{ width: 72, height: 72, borderRadius: 16 }} />
          ) : (
            <View
              style={{
                minWidth: 72,
                minHeight: 72,
                maxWidth: 96,
                paddingHorizontal: 8,
                paddingVertical: 6,
                borderRadius: 16,
                backgroundColor: color.surfaceAlt,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <P muted style={[text, { fontSize: 12, textAlign: 'center' }] as any}>{t('noLogo')}</P>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Btn label={logoUrl ? t('changeLogo') : t('addLogo')} kind="ghost" small onPress={pickLogo} />
          </View>
        </View>

        {/* مطبخ بيتي ملهاش تصنيف محل: نوعها هو التصنيف، فالسؤال ده بيتشال
            من شاشتها بدل ما يتسألها عن «المحل بيعمل إيه». */}
        {homeKitchen ? (
          <Card>
            <P style={[text, { fontWeight: '800', fontSize: 15 }] as any}>أكل بيتي</P>
                        <P muted style={text}>
              مطبخك بيظهر في تصنيف «أكل بيتي» على طول، فمش محتاج تختار نوع محل.
            </P>
          </Card>
        ) : (
          <>
        <CategoryPicker
          value={category}
          onChange={async (id) => {
            setCategory(id);
            if (shop) {
              try {
                await setShopCategory(shop.id, id === 'other' && customCategory.trim() ? customCategory.trim() : id);
              } catch {
                // The picker keeps the choice on screen; saving again retries it.
              }
            }
          }}
          otherValue={customCategory}
          onOtherChange={setCustomCategory}
          onOtherDone={async () => {
            if (shop && category === 'other' && customCategory.trim()) {
              try {
                await setShopCategory(shop.id, customCategory.trim());
              } catch {
                // Retried next time the field loses focus.
              }
            }
          }}
        />

          </>
        )}

        <Field label={homeKitchen ? 'اسم المطبخ' : goods ? 'اسم صفحتك' : t('shopName')} value={name} onChangeText={setName} placeholder={goods ? 'حاجات أم سعاد' : 'فرن الحاج سيد'} />
        <Field
          label={t('phoneLabel')}
          value={phone}
          onChangeText={setPhone}
          placeholder="01000000000"
          keyboardType="phone-pad"
        />
        <Field
          label={t('addressLabel')}
          value={address}
          onChangeText={setAddress}
          placeholder={t('addressPlaceholder')}
          multiline
        />
        {goods ? null : (
          <>
            <Field
              label={t('prepTimeMinutes')}
              value={prep}
              onChangeText={setPrep}
              placeholder="15"
              keyboardType="number-pad"
            />
            <HelpLink slug="shop-prep-time" text="وقت التحضير بيتحسب إزاي؟" />
          </>
        )}
        <Field
          label={t('walletNumber')}
          value={wallet}
          onChangeText={(next) => {
            setWallet(next);
            setWalletTouched(true);
          }}
          placeholder="01000000000"
          keyboardType="phone-pad"
        />
        <HelpLink slug="shop-no-wallet-number" text="معنديش رقم محفظة؟" />
        <Field
          label={t('externalLink')}
          value={external}
          onChangeText={setExternal}
          placeholder="https://"
          autoCapitalize="none"
        />

        <View style={{ gap: 6 }}>
          <P muted>
            {lat != null && lng != null
              ? t('locationSet', { coords: `\u2066${lat.toFixed(5)}, ${lng.toFixed(5)}\u2069` })
              : t('locationNotSet')}
          </P>
          <Btn label={t('useMyLocation')} kind="ghost" small onPress={useMyLocation} />
          {lat == null || lng == null ? (
            <P muted>أو حرّك الخريطة تحت لحد مكان المحل ودوس عليه، والدبوس هيثبت هناك.</P>
          ) : null}
        </View>

        <MapPin
          lat={lat ?? mapCenter.lat}
          lon={lng ?? mapCenter.lng}
          onPick={(nextLat, nextLng) => {
            setLat(nextLat);
            setLng(nextLng);
            setNotice(t('locationFromMap'));
          }}
        />

        {/* كارت المستندات بيتعرض قبل ما المحل يتعمل كمان. كان مربوط بـshop،
            فمحل جديد بيشوف الحالة («مش مرفوع») من غير أي زرار رفع، ويفضل
            واقف مكانه للأبد. الرفع نفسه مش محتاج صف المحل: بيكتب على
            documents بالمستخدم وsave_my_document. */}
        <DocumentList role="shop" homeKitchen={homeKitchen} state={review} onChanged={load} />

        {homeKitchen && !shop ? (
          <Pressable
            onPress={() => setConsent((v) => !v)}
            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}
            testID="kitchen-consent"
          >
            <P style={text}>{consent ? '☑' : '☐'}</P>
            <P style={[text, { flex: 1 }]}>
              أوافق إن زيو بتاخد ١٠٪ من سعر الأكل اللي أنا بحدده، مش من التوصيل، وإن النسبة دي بتبدأ ١ مارس
              (قبل كده مفيش أي خصم). وأنا اللي بحدد أسعاري، وأقدر أعدّلها وقت ما أحب.
            </P>
          </Pressable>
        ) : null}

        <Btn
          label={shop ? t('saveChanges') : homeKitchen ? 'افتح مطبخك' : t('createShop')}
          busy={saving}
          disabled={homeKitchen && !shop && !consent}
          onPress={save}
        />
      </Card>

      {shop ? (
        <Btn label={homeKitchen ? 'رجوع لمطبخي' : goods ? 'رجوع لصفحتي' : t('backToMyShop')} kind="ghost" onPress={() => router.replace('/shop')} />
      ) : null}
    </Screen>
  );
}
