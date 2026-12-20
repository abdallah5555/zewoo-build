import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Image, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Btn, Card, Chip, H1, Loading, Note, P, Screen } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { color, radius, space, type as T } from '../../src/design/tokens';
import { egpToCents, priceProblem } from '../../src/lib/format';
import { useI18n } from '../../src/lib/i18n';
import { reported } from '../../src/lib/errorReport';
import { pickImage } from '../../src/lib/pickImage';
import { myShops, saveProduct, uploadShopImage, type Shop } from '../../src/lib/shops';
import { photoButtonKey, photoRequiredKey, photoThing } from '../../src/lib/shopWording';

// مرجع خانة النص: نوع النسخة نفسها، مش نوع المكوّن — عشان .focus() يبقى موجود.
type InputRef = ComponentRef<typeof TextInput>;

/**
 * إدخال سريع للأصناف: صف = اسم + سعر، والكيبورد ما يقفلش بين الصفوف.
 *
 * ليه موجود: الشاشة القديمة فيها ٧ خانات + سويتش + زرارين لكل صنف، والحد الأدنى
 * فيها ٤ دوسات وسكرول وكيبورد بيفتح ويقفل — يعني ١٠ أصناف = ٤٠ دوسة. هنا الرقم
 * بيبقى دوسة واحدة لكل صف زيادة، والكيبورد بيفضل مفتوح من أول اسم لآخر سعر.
 *
 * الشاشة القديمة ما اتلمستش: دي بتضيف، وهي اللي بتعدّل وتشيل وترفع صور.
 *
 * مفيش خانة «قسم» هنا بقصد: عمود products.category موجود في الداتابيز بس مفيش
 * حاجة في التطبيق بتقراه (العميل بيفلتر بفئة المحل، مش بفئة الصنف). إضافته كانت
 * هتبقى حقل زيادة بيتكتب ومحدش بيقراه.
 */
// photo: مسار الصورة المحلية قبل الرفع. الصورة شرط لكل صنف (قرار main ٢٠ ديسمبر)،
// فالصف مش «جاهز» غير لما يكون معاه صورة.
type Row = { key: number; name: string; price: string; photo?: string };

/** أصناف بتتكرر في كل منيو تقريبًا، بدوسة واحدة تملّي الاسم والسعر. */
const SUGGESTIONS: { name: string; price: string }[] = [
  { name: 'فول', price: '15' },
  { name: 'طعمية', price: '10' },
  { name: 'كشري', price: '25' },
  { name: 'بطاطس', price: '20' },
  { name: 'شاي', price: '5' },
  { name: 'قهوة', price: '15' },
  { name: 'عصير', price: '20' },
  { name: 'مياه', price: '5' },
];

let nextKey = 1;
const emptyRow = (): Row => ({ key: nextKey++, name: '', price: '' });

/** الصف جاهز للحفظ: اسم + سعر + صورة. */
function rowReady(row: Row): boolean {
  return row.name.trim().length >= 2 && priceProblem(row.price) === null && !!row.photo;
}

/** مكتوب صح بس ناقصه صورة — رسالة مختلفة عشان البائع يعرف يعمل إيه. */
function rowNeedsPhoto(row: Row): boolean {
  return row.name.trim().length >= 2 && priceProblem(row.price) === null && !row.photo;
}

/** جملة الغلط اللي تحت خانة السعر، لو فيه غلط. الصف الفاضي مش غلط. */
function priceHint(
  price: string,
  t: (key: 'quickPriceNotNumber' | 'quickPriceTooLarge') => string,
): string | null {
  const problem = priceProblem(price);
  if (problem === 'notNumber') return t('quickPriceNotNumber');
  if (problem === 'tooLarge') return t('quickPriceTooLarge');
  return null;
}

export default function QuickAdd() {
  const { t, text } = useI18n();
  const router = useRouter();
  const [shop, setShop] = useState<Shop | null>(null);
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // الصف اللي بيتحفظ لوحده دلوقتي — عشان زراره هو بس اللي يبقى «بيحفظ».
  const [savingKey, setSavingKey] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // صورة المنيو كمرجع جانبي: بتتقرا بالعين وبس. مفيش أي استخراج أوتوماتيك
  // هنا، ومفيش رفع للسيرفر — الأصناف بتتكتب وتتحفظ بإيد صاحب المحل.
  const [menuPhoto, setMenuPhoto] = useState<string | null>(null);
  // بائع «حاجات من البيت» معندوش منيو: نفس المرجع، بس الكلام بيقول «صورة».
  const goods = shop?.seller_kind === 'home_goods';
  // كلمة الصورة من دالة واحدة: «الطبق» للمطعم و«الحاجة» لبائع الحاجات.
  const photoKind = photoThing(shop?.seller_kind);
  const nameRefs = useRef<Record<number, InputRef | null>>({});
  const priceRefs = useRef<Record<number, InputRef | null>>({});

  useFocusEffect(
    useCallback(() => {
      (async () => {
        try {
          const shops = await myShops();
          setShop(shops[0] ?? null);
        } catch (caught) {
          setError(reported('quick add shops', caught));
        } finally {
          setLoading(false);
        }
      })();
    }, []),
  );

  function setRow(key: number, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function addRow(focus = true) {
    const row = emptyRow();
    setRows((current) => [...current, row]);
    if (focus) {
      // بعد ما الصف يترسم، الفوكس بيروح على خانة الاسم — الكيبورد بيفضل مفتوح.
      setTimeout(() => nameRefs.current[row.key]?.focus(), 80);
    }
  }

  function fillSuggestion(name: string, price: string) {
    const last = rows[rows.length - 1];
    const target = last && !last.name.trim() ? last : emptyRow();
    if (target.key === last?.key) {
      setRow(target.key, { name, price });
      priceRefs.current[target.key]?.focus();
      return;
    }
    setRows((current) => [...current, { ...target, name, price }]);
  }

  async function saveAll() {
    if (!shop) return;
    setError(null);
    setNotice(null);
    const ready = rows.filter(rowReady);
    const skipped = rows.filter((row) => !ready.includes(row));
    const noPhoto = rows.filter(rowNeedsPhoto);
    if (ready.length === 0) {
      // لو الناقص صورة بس، الرسالة تقول كده بدل «اسم وسعر» — البائع بيعرف يعمل إيه.
      setError(noPhoto.length > 0 ? t('quickNeedsPhoto', { n: String(noPhoto.length) }) : t('quickNothing'));
      return;
    }
    setSaving(true);
    let saved = 0;
    const failed: number[] = [];
    for (const row of ready) {
      try {
        // الصورة بتترفع الأول، وبعد كده الصنف بيتحفظ ومعاه رابطها.
        const imageUrl = await uploadShopImage(shop.id, 'items', row.photo!);
        await saveProduct({
          shop_id: shop.id,
          name: row.name.trim(),
          description: null,
          price_cents: egpToCents(row.price),
          image_url: imageUrl,
          is_available: true,
        });
        saved += 1;
      } catch (caught) {
        failed.push(row.key);
        setError(reported('quick add save product', caught));
      }
    }
    // اللي اتحفظ بيتشال، واللي فشل واللي ناقص بيفضلوا على الشاشة — مفيش شغل بيضيع.
    const keep = new Set<number>([...failed, ...skipped.map((row) => row.key)]);
    setRows((current) => {
      const left = current.filter((row) => keep.has(row.key));
      return left.length > 0 ? left : [emptyRow()];
    });
    if (saved > 0) setNotice(t('quickSaved', { n: String(saved) }));
    if (skipped.length > 0) setError(t('quickSkipped', { n: String(skipped.length) }));
    setSaving(false);
  }

  /**
   * حفظ صف واحد لوحده.
   *
   * ليه: صاحب المحل بيقرا صنف من صورة المنيو، بيتأكد منه بعينه، وبعدين بيحفظه
   * فورًا — مش لازم يخلّص الصفحة كلها الأول. الصف بيتشال من قدامه أول ما ينجح،
   * والفوكس بيروح على الصف اللي بعده، فالإيقاع بيفضل مستمر.
   *
   * لو الحفظ فشل، الصف بيفضل مكانه بكل اللي مكتوب فيه — مفيش شغل بيضيع.
   */
  async function saveRow(row: Row) {
    if (!shop || savingKey !== null) return;
    setError(null);
    setNotice(null);
    if (row.name.trim().length < 2 || priceProblem(row.price) !== null) {
      setError(t('quickNothing'));
      return;
    }
    if (!row.photo) {
      setError(t(photoRequiredKey(photoKind)));
      return;
    }
    const name = row.name.trim();
    const index = rows.findIndex((item) => item.key === row.key);
    setSavingKey(row.key);
    try {
      const imageUrl = await uploadShopImage(shop.id, 'items', row.photo);
      await saveProduct({
        shop_id: shop.id,
        name,
        description: null,
        price_cents: egpToCents(row.price),
        image_url: imageUrl,
        is_available: true,
      });
      setRows((current) => {
        const left = current.filter((item) => item.key !== row.key);
        return left.length > 0 ? left : [emptyRow()];
      });
      setNotice(t('quickSavedOne', { name }));
      const next = rows[index + 1];
      if (next) setTimeout(() => nameRefs.current[next.key]?.focus(), 80);
    } catch (caught) {
      setError(reported('quick add save row', caught));
    } finally {
      setSavingKey(null);
    }
  }

  if (loading) return <Loading />;

  if (!shop) {
    return (
      <Screen>
        <H1 style={text}>{t('quickAddTitle')}</H1>
        <Note tone="warn">{t('quickNoShop')}</Note>
      </Screen>
    );
  }

  const readyCount = rows.filter(rowReady).length;

  return (
    <Screen>
      <H1 style={text}>{t('quickAddTitle')}</H1>
      <P muted style={text}>
        {t('quickAddHint')}
      </P>
      {notice ? <Note tone="ok">{notice}</Note> : null}
      {error ? <Note tone="warn">{error}</Note> : null}

      <Card>
        <View style={{ gap: space.sm }}>
          <P style={text}>{goods ? 'صوّر الورقة اللي بتكتب منها، أو اختار صورتها، وتبقى قدامك وانت بتكتب. الحاجات بتتحفظ بإيدك.' : 'صوّر المنيو أو اختار صورته، وتبقى قدامك وانت بتكتب. الأصناف بتتحفظ بإيدك.'}</P>
          {menuPhoto ? (
            <View style={{ gap: space.sm }}>
              <Image source={{ uri: menuPhoto }} style={{ width: '100%', height: 190, borderRadius: radius.md }} resizeMode="contain" />
              <Btn label="شيل الصورة" kind="ghost" small onPress={() => setMenuPhoto(null)} />
            </View>
          ) : (
            <Btn
              label={goods ? "اختار صورة للمرجع" : "اختار صورة المنيو"}
              kind="secondary"
              onPress={async () => {
                try {
                  const picked = await pickImage({ quality: 0.8 });
                  if (picked) setMenuPhoto(picked.uri);
                } catch {
                  setError('مش قادرين نفتح الصور. اسمح للتطبيق بالوصول للصور من إعدادات الموبايل.');
                }
              }}
            />
          )}
        </View>
      </Card>

      <Card>
        <P style={text}>{t('quickSuggestions')}</P>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {SUGGESTIONS.map((item) => (
            <Chip key={item.name} label={`${item.name} · ${item.price}`} onPress={() => fillSuggestion(item.name, item.price)} />
          ))}
        </View>
      </Card>

      {rows.map((row, index) => (
        <Card key={row.key}>
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
            <View style={{ flex: 2, gap: 6 }}>
              <Text style={[T.caption, text, { color: color.muted }]}>{`${t('quickName')} ${index + 1}`}</Text>
              <TextInput
                ref={(element) => {
                  nameRefs.current[row.key] = element;
                }}
                value={row.name}
                onChangeText={(value) => setRow(row.key, { name: value })}
                placeholder={t('quickNamePlaceholder')}
                placeholderTextColor={color.faint}
                style={[styles.input, text]}
                returnKeyType="next"
                // submitBehavior="submit" مش blurOnSubmit: من 0.71 و«blurOnSubmit»
                // مبقى مضمون، والافتراضي على السطر الواحد بيقفل الكيبورد وينقل
                // لبره الخانة — فكان «التالي» مش بينقل من الاسم للسعر.
                submitBehavior="submit"
                onSubmitEditing={() => priceRefs.current[row.key]?.focus()}
                autoFocus={index === 0}
              />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={[T.caption, text, { color: color.muted }]}>{t('quickPrice')}</Text>
              <TextInput
                ref={(element) => {
                  priceRefs.current[row.key] = element;
                }}
                value={row.price}
                onChangeText={(value) => setRow(row.key, { price: value })}
                placeholder="25"
                placeholderTextColor={color.faint}
                keyboardType="decimal-pad"
                style={[styles.input, text]}
                returnKeyType="next"
                submitBehavior="submit"
                // «التالي» من السعر بيفتح الصنف اللي بعده ويفضل في نفس الشاشة،
                // فالعميل مش محتاج يلمس الزرار (ولمسة الزرار هي اللي كانت بتقفل
                // الكيبورد وتفتحه تاني مع كل صنف).
                onSubmitEditing={() => {
                  const next = rows[index + 1];
                  if (next) nameRefs.current[next.key]?.focus();
                  else addRow();
                }}
              />
            </View>
          </View>
          {/* رسالة السعر تحت الصف كله، مش جوه عمود السعر: جوه العمود كانت بتزقّق
              الاسم وتحوّل الصف لعمودين ملخبطين. */}
          {priceHint(row.price, t) ? <Note tone="warn">{priceHint(row.price, t)}</Note> : null}
          {/* الصورة شرط لكل صنف: زرار صغير جنب الصف، وبيتحوّل لمعاينة بعد ما تختار. */}
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            {row.photo ? (
              <>
                <Image source={{ uri: row.photo }} style={{ width: 44, height: 44, borderRadius: radius.md }} />
                <Btn
                  label={t('pickPhoto')}
                  kind="ghost"
                  small
                  onPress={async () => {
                    try {
                      const picked = await pickImage({ quality: 0.8 });
                      if (picked) setRow(row.key, { photo: picked.uri });
                    } catch {
                      setError('مش قادرين نفتح الصور. اسمح للتطبيق بالوصول للصور من إعدادات الموبايل.');
                    }
                  }}
                />
              </>
            ) : (
              <Btn
                label={t(photoButtonKey(photoKind))}
                kind="secondary"
                small
                onPress={async () => {
                  try {
                    const picked = await pickImage({ quality: 0.8 });
                    if (picked) setRow(row.key, { photo: picked.uri });
                  } catch {
                    setError('مش قادرين نفتح الصور. اسمح للتطبيق بالوصول للصور من إعدادات الموبايل.');
                  }
                }}
              />
            )}
          </View>
          {rowNeedsPhoto(row) ? <Note tone="warn">{t(photoRequiredKey(photoKind))}</Note> : null}
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            <Btn
              label={t('quickSaveRow')}
              kind="secondary"
              small
              busy={savingKey === row.key}
              disabled={savingKey !== null || !rowReady(row)}
              onPress={() => saveRow(row)}
            />
            {index === rows.length - 1 ? (
              <Btn label={t('quickNext')} kind="ghost" small onPress={() => addRow()} />
            ) : null}
          </View>
        </Card>
      ))}

      <Btn
        label={`${t('quickSaveAll')} (${readyCount})`}
        busy={saving}
        onPress={saveAll}
      />
      <Btn label={t('quickBack')} kind="ghost" onPress={() => router.back()} />
    </Screen>
  );
}

const styles = {
  input: {
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    backgroundColor: color.surface,
    color: color.ink,
    fontSize: 16,
  },
} as const;
