import AsyncStorage from '@react-native-async-storage/async-storage';
import { color, space, type as T } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';
import { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { pickImage as pickImageShared } from '../../src/lib/pickImage';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, Chip, Divider, Field, H1, H2, Loading, Note, P, Screen, Toggle } from '../../src/components/ui';
import { WEEKDAYS, cookDaysText } from '../../src/lib/homeKitchen';
import { centsToInput, egp, egpToCents, latinDigits, priceProblem } from '../../src/lib/format';
import { fixProductPhoto } from '../../src/lib/productPhoto';
import { photoButtonKey, photoRequiredKey, photoThing } from '../../src/lib/shopWording';
import { useI18n } from '../../src/lib/i18n';
import { reported, reportHandled } from '../../src/lib/errorReport';
import { readableDbError } from '../../src/lib/messages';
import {
  deleteProduct,
  listProducts,
  myShops,
  saveProduct,
  setProductAvailable,
  uploadShopImage,
  type Product,
  type Shop,
} from '../../src/lib/shops';

type Draft = {
  id?: string;
  name: string;
  description: string;
  price: string;
  imageUrl: string | null;
  localImage: string | null;
  fixedImage: string | null;
  fixSteps: string[];
  isAvailable: boolean;
  prep: string;
  /** السعر قبل العرض بالجنيه، فاضي معناها مفيش عرض. */
  offer: string;
  /** الكمية الباقية، فاضي معناها مش بيتابع الكمية. */
  stock: string;
  /** تحت الرقم ده بنقول «قرب يخلص». */
  lowStock: string;
  /** أيام الطبخ لمطبخ بيتي. null معناها كل يوم. */
  cookDays: number[] | null;
};

/**
 * مسودة الصنف الجديد: اللي صاحب المحل بيكتبه بإيده (الاسم والوصف والسعر والعرض
 * والكمية ووقت التحضير وأيام الطبخ). الصور مش هنا: اللي بيتختار من الجهاز blob
 * مؤقت وبيموت مع الصفحة. بتحفظ للصنف الجديد بس — تعديل صنف موجود بيبدأ من
 * بياناته هو، ومش عايزين مسودة قديمة تكتب فوقها.
 */
const PRODUCT_DRAFT_KEY = 'zewoo.product.draft';
type ProductDraft = Partial<
  Pick<Draft, 'name' | 'description' | 'price' | 'prep' | 'offer' | 'stock' | 'lowStock' | 'cookDays' | 'isAvailable'>
>;

const emptyDraft: Draft = {
  name: '',
  description: '',
  price: '',
  imageUrl: null,
  localImage: null,
  fixedImage: null,
  fixSteps: [],
  isAvailable: true,
  prep: '',
  offer: '',
  stock: '',
  lowStock: '5',
  cookDays: null,
};

export default function Catalogue() {
  const router = useRouter();
  const { t, text } = useI18n();
  const [shop, setShop] = useState<Shop | null>(null);
  // Deleting an item is not undoable, so it takes a second tap.
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  // صورة المنيو كمرجع جانبي: البائع بيقرا منها ويكتب بإيده. مفيش OCR (قرار
  // main ٢٠ ديسمبر: العربي مش مدعوم في ML Kit، وTesseract بيقرا الأسعار نويز).
  const [refPhoto, setRefPhoto] = useState<string | null>(null);
  const [refZoom, setRefZoom] = useState(false);
  const [saving, setSaving] = useState(false);
  // مطبخ بيتي بيعدّل أيام الطبخ والكمية اليومية، مش مخزون واحد ثابت.
  const homeKitchen = shop?.seller_kind === 'home_kitchen';
  // «حاجات من البيت»: نفس الشاشة، بس الكلام بيقول «حاجات» مش «منيو»، ومفيش
  // أي كلام عن تحضير — البائع ده مش بيطبخ حاجة.
  const goods = shop?.seller_kind === 'home_goods';
  // كلمة الصورة (طبق/حاجة) بتيجي من دالة واحدة — عشان متتكررش غلط تالت مرة.
  const photoThingKind = photoThing(shop?.seller_kind);
  const pageTitle = goods ? 'الحاجات' : t('catalogue');
  // سعر البايتة اللي بتتكتب دلوقتي، عشان البايتة تشوف نصيبها وهي بتسعّر.
  // النسبة ١٠٪ على سعر الأكل بس (مش على التوصيل)، ومقفولة لحد ١ مارس.
  const kitchenPriceCents = homeKitchen && draft ? egpToCents(draft.price) : 0;
  const kitchenCutCents = Math.round(kitchenPriceCents / 10);

  const load = useCallback(async () => {
    try {
      setError(null);
      const shops = await myShops();
      const mine = shops[0] ?? null;
      setShop(mine);
      setProducts(mine ? await listProducts(mine.id) : []);
    } catch (caught) {
      setError(reported('catalogue load', caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  function edit(product: Product) {
    setNotice(null);
    setDraft({
      id: product.id,
      name: product.name,
      description: product.description ?? '',
      price: centsToInput(product.price_cents),
      imageUrl: product.image_url,
      localImage: null,
      fixedImage: null,
      fixSteps: [],
      isAvailable: product.is_available,
      prep: product.prep_minutes == null ? '' : String(product.prep_minutes),
      offer: product.compare_price_cents == null ? '' : centsToInput(product.compare_price_cents),
      stock: product.stock_qty == null ? '' : String(product.stock_qty),
      lowStock: product.low_stock_threshold == null ? '5' : String(product.low_stock_threshold),
      cookDays: product.cook_days ?? null,
    });
  }

  async function pickImage() {
    let picked: string | null = null;
    try {
      const chosen = await pickImageShared({ aspect: [1, 1], quality: 0.6 });
      picked = chosen ? chosen.uri : null;
    } catch (caught: any) {
      reportHandled('catalogue product photo', caught);
      if (String(caught?.message) === 'PHOTO_ACCESS') setError(t('photoAccess'));
      else setError(readableDbError(String(caught?.message ?? '')));
      return;
    }
    if (!picked || !draft) return;
    setDraft({ ...draft, localImage: picked, fixedImage: null, fixSteps: [] });
    const fixed = await fixProductPhoto(picked);
    if (fixed) setDraft((current) => (current ? { ...current, fixedImage: fixed.image, fixSteps: fixed.steps } : current));
  }

  useEffect(() => {
    if (!draft || draft.id) return;
    if (!draft.name && !draft.description && !draft.price && !draft.prep && !draft.offer && !draft.stock) return;
    const payload: ProductDraft = {
      name: draft.name,
      description: draft.description,
      price: draft.price,
      prep: draft.prep,
      offer: draft.offer,
      stock: draft.stock,
      lowStock: draft.lowStock,
      cookDays: draft.cookDays,
      isAvailable: draft.isAvailable,
    };
    AsyncStorage.setItem(PRODUCT_DRAFT_KEY, JSON.stringify(payload)).catch(() => undefined);
  }, [draft]);

  // «ضيف صنف»: بيفتح صنف جديد وبيرجّع اللي اتكتب قبل كده لو موجود.
  async function startNew() {
    let saved: ProductDraft = {};
    try {
      const raw = await AsyncStorage.getItem(PRODUCT_DRAFT_KEY);
      if (raw) saved = JSON.parse(raw) as ProductDraft;
    } catch {
      saved = {};
    }
    setNotice(null);
    setDraft({
      ...emptyDraft,
      ...saved,
      localImage: null,
      fixedImage: null,
      fixSteps: [],
      imageUrl: null,
    });
  }

  async function save() {
    if (!shop || !draft) return;
    setError(null);
    setNotice(null);
    if (draft.name.trim().length < 2) return setError(t('needItemName'));
    // الصورة شرط، مش اختيار (قرار main ٢٠ ديسمبر): صنف من غير صورة ميتحفظش.
    if (!(draft.fixedImage ?? draft.localImage ?? draft.imageUrl)) {
      return setError(t(photoRequiredKey(photoThingKind)));
    }
    // السقف قبل السيرفر: رقم كبير على عمود integer بيرجع رسالة قاعدة بيانات.
    const priceIssue = priceProblem(draft.price);
    if (priceIssue === 'tooLarge') return setError(t('priceTooLarge'));
    if (priceIssue === 'notNumber') return setError(t('priceNotNumber'));
    const cents = egpToCents(draft.price);
    if (cents <= 0) return setError(t('needPrice'));
    const prepText = draft.prep.trim();
    let prepMinutes: number | null = null;
    if (prepText) {
      if (!/^\d{1,3}$/.test(prepText) || Number(prepText) > 240) return setError(t('itemPrepRange'));
      prepMinutes = Number(prepText);
    }
    // العرض اختياري: لو مكتوب لازم يكون أعلى من السعر، عشان المشطوب يبقى قديم فعلاً.
    const offerText = draft.offer.trim();
    let compareCents: number | null = null;
    if (offerText) {
      if (priceProblem(offerText) === 'tooLarge') return setError(t('priceTooLarge'));
      if (priceProblem(offerText) === 'notNumber') return setError(t('priceNotNumber'));
      compareCents = egpToCents(offerText);
      if (compareCents <= cents) return setError(t('offerMustExceed'));
    }
    const stockText = draft.stock.trim();
    let stockQty: number | null = null;
    if (stockText) {
      if (!/^\d{1,4}$/.test(stockText) || Number(stockText) > 9999) return setError(t('stockRange'));
      stockQty = Number(stockText);
    }
    const lowText = draft.lowStock.trim();
    let lowStock: number = 5;
    if (lowText) {
      if (!/^\d{1,3}$/.test(lowText) || Number(lowText) > 999) return setError(t('lowStockRange'));
      lowStock = Number(lowText);
    }
    setSaving(true);
    try {
      let imageUrl = draft.imageUrl;
      const chosen = draft.fixedImage ?? draft.localImage;
      if (chosen) imageUrl = await uploadShopImage(shop.id, 'items', chosen);
      await saveProduct({
        id: draft.id,
        shop_id: shop.id,
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        price_cents: cents,
        image_url: imageUrl,
        is_available: draft.isAvailable,
        prep_minutes: prepMinutes,
        compare_price_cents: compareCents,
        stock_qty: stockQty,
        low_stock_threshold: lowStock,
        // مطبخ بيتي: أيام الطبخ بتبعت مع الصنف. المحل العادي ما بيبعتهاش خالص.
        ...(homeKitchen ? { cook_days: draft.cookDays } : {}),
      });
      await AsyncStorage.removeItem(PRODUCT_DRAFT_KEY).catch(() => undefined);
      setDraft(null);
      setNotice(t('saved'));
      await load();
    } catch (caught) {
      setError(reported('catalogue save product', caught));
    } finally {
      setSaving(false);
    }
  }

  async function toggle(product: Product) {
    try {
      await setProductAvailable(product.id, !product.is_available);
      setProducts((current) =>
        current.map((row) => (row.id === product.id ? { ...row, is_available: !row.is_available } : row)),
      );
    } catch (caught) {
      setError(reported('catalogue toggle availability', caught));
    }
  }

  async function remove(product: Product) {
    setError(null);
    try {
      await deleteProduct(product.id);
      setProducts((current) => current.filter((row) => row.id !== product.id));
    } catch (caught) {
      setError(reported('catalogue delete product', caught));
    }
  }

  if (loading) return <Loading />;
  if (!shop) {
    return (
      <Screen>
        <H1 style={text}>{pageTitle}</H1>
        <Note>{t('openShopPageFirst')}</Note>
        <Btn label={t('setupShop')} onPress={() => router.replace('/setup')} />
      </Screen>
    );
  }

  return (
    <Screen>
      {/* صورة المنيو بحجم الشاشة: البائع بيكبّرها ويقرا منها. */}
      <Modal visible={refZoom} animationType="fade" transparent onRequestClose={() => setRefZoom(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.94)' }}>
          <ScrollView
            maximumZoomScale={4}
            minimumZoomScale={1}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
          >
            {refPhoto ? (
              <Image source={{ uri: refPhoto }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
            ) : null}
          </ScrollView>
          <View style={{ padding: 14, gap: 8 }}>
            {Platform.OS === 'web' && refPhoto ? (
              <Btn label="افتح الصورة في تاب جديد" kind="secondary" small onPress={() => Linking.openURL(refPhoto)} />
            ) : null}
            <Btn label="اقفل" kind="primary" small onPress={() => setRefZoom(false)} />
          </View>
        </View>
      </Modal>
      <H1 style={text}>{pageTitle}</H1>
      <P muted style={text}>{shop.name}</P>
      {error ? <Note tone="danger">{error}</Note> : null}
      {notice ? <Note tone="ok">{notice}</Note> : null}

      {draft ? (
        <Card>
          <H2 style={text}>{draft.id ? t('editItem') : t('newItem')}</H2>
          {/* الصورة المرجعية مفتوحة فوق الخانات، مش مرفوعة في الآخر: البائع
              بيبص عليها وياخد الاسم والسعر منها وهو بيكتب. */}
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            {refPhoto ? (
              <>
                <Pressable onPress={() => setRefZoom(true)} accessibilityLabel={goods ? "كبّر الصورة" : "كبّر صورة المنيو"}>
                  <Image source={{ uri: refPhoto }} style={{ width: 84, height: 84, borderRadius: 12 }} resizeMode="cover" />
                </Pressable>
                <View style={{ flex: 1, gap: 6 }}>
                  <Btn label="كبّر الصورة" kind="secondary" small onPress={() => setRefZoom(true)} />
                  <Btn label="شيل الصورة" kind="ghost" small onPress={() => setRefPhoto(null)} />
                </View>
              </>
            ) : (
              <View style={{ flex: 1 }}>
                <Btn
                  label={goods ? "صورة للمرجع" : "صورة المنيو للمرجع"}
                  kind="ghost"
                  small
                  onPress={async () => {
                    try {
                      const picked = await pickImageShared({ quality: 0.8 });
                      if (picked) setRefPhoto(picked.uri);
                    } catch {
                      setError('مش قادرين نفتح الصور. اسمح للتطبيق بالوصول للصور من إعدادات الموبايل.');
                    }
                  }}
                />
              </View>
            )}
          </View>
          {refPhoto ? (
            <P muted style={text}>
              {goods
                ? "الصورة مرجع بس — اسم الحاجة وسعرها بيتكتبوا بإيدك."
                : "الصورة مرجع بس — أسماء الأصناف وأسعارها بتتكتب بإيدك."}
            </P>
          ) : null}
          {draft.fixedImage && draft.localImage ? (
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <View style={{ alignItems: 'center', gap: 4 }}>
                <Image source={{ uri: draft.localImage }} style={{ width: 78, height: 78, borderRadius: 12 }} />
                <Text style={[T.caption, text, { color: color.muted }]}>قبل</Text>
              </View>
              <View style={{ alignItems: 'center', gap: 4 }}>
                <Image source={{ uri: draft.fixedImage }} style={{ width: 78, height: 78, borderRadius: 12 }} />
                <Text style={[T.caption, text, { color: color.success }]}>بعد</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[T.small, text, { fontWeight: '700' }]}>الصورة اتظبطت</Text>
                {draft.fixSteps.length > 0 ? (
                  <Text style={[T.caption, text, { color: color.muted }]} numberOfLines={3}>
                    {draft.fixSteps.join(' · ')}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            {draft.localImage || draft.imageUrl ? (
              <Image
                source={{ uri: draft.localImage ?? draft.imageUrl ?? undefined }}
                style={{ width: 64, height: 64, borderRadius: 12 }}
              />
            ) : (
              <View
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 12,
                  backgroundColor: color.surfaceAlt,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <P muted style={text}>{t('noPhoto')}</P>
              </View>
            )}
            <View style={{ flex: 1 }}>
              {/* الصورة مطلوبة: الزرار بيقول الكلمة الصح لنوع المحل (طبق/حاجة). */}
              <Btn
                label={draft.localImage || draft.imageUrl ? t('pickPhoto') : t(photoButtonKey(photoThingKind))}
                kind={draft.localImage || draft.imageUrl ? 'ghost' : 'secondary'}
                small
                onPress={pickImage}
              />
            </View>
            {draft.localImage || draft.imageUrl ? (
              <View style={{ flex: 1 }}>
                {/* صنف اترفعت له صورة غلط كان لازم يستبدلها بصورة تانية بس؛
                    مفيش طريق يرجّع الصنف من غير صورة. */}
                <Btn
                  label={t('removePhoto')}
                  kind="danger"
                  small
                  onPress={() => setDraft({ ...draft, imageUrl: null, localImage: null, fixedImage: null, fixSteps: [] })}
                />
              </View>
            ) : null}
          </View>
          {draft.localImage || draft.imageUrl ? (
            <P muted style={text}>{t('removePhotoHint')}</P>
          ) : (
            <Note tone="warn">{t(photoRequiredKey(photoThingKind))}</Note>
          )}
          <Field
            label={t('nameLabel')}
            value={draft.name}
            onChangeText={(text) => setDraft({ ...draft, name: text })}
            placeholder="فول مدمس"
          />
          <Field
            label={t('descriptionLabel')}
            value={draft.description}
            onChangeText={(text) => setDraft({ ...draft, description: text })}
            placeholder={t('optional')}
            multiline
          />
          <Field
            label={t('priceEgp')}
            value={draft.price}
            onChangeText={(text) => setDraft({ ...draft, price: text })}
            placeholder="25"
            keyboardType="decimal-pad"
          />
          {homeKitchen && kitchenPriceCents > 0 ? (
            <View style={{ gap: 4 }}>
              <P style={text}>
                {t('kitchenShare')
                  .replace('{p}', egp(kitchenPriceCents))
                  .replace('{c}', egp(kitchenCutCents))
                  .replace('{n}', egp(kitchenPriceCents - kitchenCutCents))}
              </P>
              <P muted style={text}>
                {t('kitchenShareNote')}
              </P>
            </View>
          ) : null}
          {goods ? null : (
            <>
              <Field
                label={t('itemPrepLabel')}
                value={draft.prep}
                onChangeText={(text) => setDraft({ ...draft, prep: text })}
                placeholder={shop ? String(shop.prep_minutes) : '15'}
                keyboardType="number-pad"
              />
              <P muted style={text}>{t('itemPrepHint')}</P>
            </>
          )}
          <Divider />
          <H2 style={text}>{t('signalsSection')}</H2>
          <Field
            label={t('offerPriceLabel')}
            testID="field-offer"
            value={draft.offer}
            onChangeText={(text) => setDraft({ ...draft, offer: text })}
            placeholder={draft.price || '35'}
            keyboardType="decimal-pad"
          />
          <P muted style={text}>{t('offerPriceHint')}</P>
          {homeKitchen ? (
            <View style={{ gap: 8 }}>
              <P style={text}>{t('kitchenDaysLabel')}</P>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {WEEKDAYS.map((label, day) => (
                  <Chip
                    key={label}
                    label={label}
                    active={draft.cookDays ? draft.cookDays.includes(day) : true}
                    onPress={() => {
                      const current = draft.cookDays ?? [0, 1, 2, 3, 4, 5, 6];
                      const next = current.includes(day)
                        ? current.filter((value) => value !== day)
                        : [...current, day].sort((a, b) => a - b);
                      setDraft({ ...draft, cookDays: next.length === 0 || next.length === 7 ? null : next });
                    }}
                  />
                ))}
              </View>
              <P muted style={text}>
                {draft.cookDays ? cookDaysText(draft.cookDays) : t('kitchenEveryDay')}
              </P>
              <P muted style={text}>عدد النهاردة بيتكتب من «مطبخي النهاردة» كل يوم، مش من هنا.</P>
            </View>
          ) : (
            <>
              <Field
                label={t('stockQtyLabel')}
                testID="field-stock"
                value={draft.stock}
                onChangeText={(text) => setDraft({ ...draft, stock: text })}
                placeholder="12"
                keyboardType="number-pad"
              />
              <P muted style={text}>{t('stockQtyHint')}</P>
              <Field
                label={t('lowStockLabel')}
                testID="field-low"
                value={draft.lowStock}
                onChangeText={(text) => setDraft({ ...draft, lowStock: text })}
                placeholder="5"
                keyboardType="number-pad"
              />
              <P muted style={text}>{t('lowStockHint')}</P>
            </>
          )}
          <Divider />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <P style={text}>{t('availableToOrder')}</P>
            <Toggle
              value={draft.isAvailable}
              onChange={(value) => setDraft({ ...draft, isAvailable: value })}
            />
          </View>
          <Btn label={t('saveItem')} busy={saving} onPress={save} />
          <Btn label={t('cancel')} kind="ghost" onPress={() => setDraft(null)} />
        </Card>
      ) : (
        <View style={{ gap: space.sm }}>
          <Btn label={t('addItem')} onPress={() => void startNew()} />
          {/* إدخال سريع: صف = اسم + سعر، والكيبورد ما يقفلش. الشاشة القديمة فوق
              زي ما هي — دي للمنيو كله مرة واحدة، وهناك الصور والتعديل. */}
          <Btn label={t('quickAddOpen')} kind="ghost" onPress={() => router.push('/quick-add' as never)} />
        </View>
      )}

      {products.length === 0 ? (
        <P muted style={text}>{t('noItemsYet')}</P>
      ) : (
        products.map((product) => (
          <Card key={product.id}>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              {product.image_url ? (
                <Image source={{ uri: product.image_url }} style={{ width: 56, height: 56, borderRadius: 12 }} />
              ) : (
                <View
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 12,
                    backgroundColor: color.surfaceAlt,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <P muted>—</P>
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <H2 style={text}>{latinDigits(product.name)}</H2>
                <P muted>
                  {egp(product.price_cents)}
                  {product.compare_price_cents != null && product.compare_price_cents > product.price_cents
                    ? `  ·  ${t('offerWas', { price: egp(product.compare_price_cents) })}`
                    : ''}
                  {product.stock_qty != null ? `  ·  ${t('stockLeft', { n: product.stock_qty })}` : ''}
                </P>
                {goods ? null : (
                  <P muted style={text}>
                    {t('prepMinutes', { n: product.prep_minutes ?? shop?.prep_minutes ?? 15 })}
                  </P>
                )}
                {homeKitchen ? <P muted style={text}>{cookDaysText(product.cook_days)}</P> : null}
                <Badge
                  label={product.is_available ? t('availableBadge') : t('hiddenBadge')}
                  tone={product.is_available ? 'ok' : 'danger'}
                />
              </View>
            </View>
            <Divider />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Btn label={t('edit')} kind="ghost" small onPress={() => edit(product)} />
              </View>
              <View style={{ flex: 1 }}>
                <Btn
                  label={product.is_available ? t('hide') : t('show')}
                  kind="ghost"
                  small
                  onPress={() => toggle(product)}
                />
              </View>
              <View style={{ flex: 1 }}>
                {confirmDelete === product.id ? (
                  <Btn
                    label={t('confirmDeleteItem')}
                    kind="danger"
                    small
                    onPress={() => {
                      setConfirmDelete(null);
                      remove(product);
                    }}
                  />
                ) : (
                  <Btn label={t('delete')} kind="danger" small onPress={() => setConfirmDelete(product.id)} />
                )}
              </View>
            </View>
          </Card>
        ))
      )}

      <Btn label={t('backToMyShop')} kind="ghost" onPress={() => router.replace('/shop')} />
    </Screen>
  );
}
