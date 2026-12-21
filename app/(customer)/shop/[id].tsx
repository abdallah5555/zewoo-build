import { SHOP_CATEGORIES } from '../../../src/lib/review';
import { color } from '../../../src/design/tokens';
import { useCallback, useState } from 'react';
import {
  Image,
  Pressable,
  View
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { Badge, Btn, Card, Divider, H1, H2, Loading, Note, P, Screen, AppBar, SectionTitle } from '../../../src/components/ui';
import { cookDaysText, isHomeGoods, isHomeKitchen, mealState, todayRows, type DayRow } from '../../../src/lib/homeKitchen';
import { useBasket } from '../../../src/lib/basket';
import { egp } from '../../../src/lib/format';
import { useI18n } from '../../../src/lib/i18n';
import { readableDbError } from '../../../src/lib/messages';
import { shopHealthBlocks, areaLine, zoneName, getShop, listProducts, myShopsList, shopProductSold, type Product, type Shop, productPrepMinutes, verifiedShops } from '../../../src/lib/shops';
import { shopOpenNow } from '../../../src/lib/shopHours';
import { reportError } from '../../../src/lib/errorReport';
import { ProductBadges, ProductPrice, ProductTile } from '../../../src/components/ProductSignals';
import { Text } from '../../../src/components/Text';
import { Icon } from '../../../src/components/Icon';
import { useAuth } from '../../../src/lib/auth';


export default function ShopScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const basket = useBasket();
  const { t, text, row, ltr, count } = useI18n();
  const [shop, setShop] = useState<Shop | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [sold, setSold] = useState<Record<string, number>>({});
  // صفوف النهاردة لمطبخ بيتي: الكمية والأيام. المطعم مالوش فيها حاجة.
  const [dayRows, setDayRows] = useState<Record<string, DayRow>>({});
  const [areaName, setAreaName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // الجلسة لازم تبقى جاهزة قبل أي قراية: الرابط اللي بيتفتح قبل ما الـauth
  // يستقر بيرجع صفر صفوف، والشاشة كانت تقول «المحل مش متاح» وهو موجود.
  // بس الجلسة، مش بيانات الحساب: `loading` بيقفل بعد ما البروفايل يوصل،
  // والبروفايل بيتبني من نداء `home_feed` الكامل (حوالي ثانية). صفحة المحل
  // مش محتاجة البروفايل، فبتستنى الجلسة بس وتبدأ قراية المحل على طول.
  const { loading: authLoading, session } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [ownShop, setOwnShop] = useState(false);
  const [verified, setVerified] = useState(false);
  // «مفتوح دلوقتي» من السيرفر (shop_open_now). null = مش عارفين، ومش «مفتوح».
  const [openNow, setOpenNow] = useState<boolean | null>(null);
  // الشهادة الصحية للمطبخ البيتي: قراية من السيرفر (نفس الدالة اللي بتحمي
  // الأوردر). «مش معروفة» = مفيش لافتة، عشان ما نكدبش على العميل.
  const [healthBlocks, setHealthBlocks] = useState(false);

  // المحل ما يطلبش من نفسه: بنعرف لو الشاشة دي محله، والزرار بيتقفل.
  useFocusEffect(
    useCallback(() => {
      (async () => {
        if (!id) return;
        const mine = await myShopsList().catch(() => []);
        setOwnShop(mine.some((entry) => entry.shop_id === id));
      })();
    }, [id]),
  );

  const load = useCallback(async () => {
    if (!id) return;
    // لسه بنجهّز الجلسة: استنى، ما تقراش وما تقولش «مش متاح».
    if (authLoading && !session) return;
    try {
      setError(null);
      let [loadedShop, loadedProducts] = await Promise.all([getShop(id), listProducts(id)]);
      // رابط محل بيتفتح قبل ما الجلسة تخلص بترجّع صفر صفوف، والشاشة كانت
      // تفضل «المحل مش متاح» للأبد. محاولة تانية بعد لحظة، والمحل اللي فعلًا
      // مش موجود أو مش مسموح بيفضل null.
      if (!loadedShop) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        loadedShop = await getShop(id).catch(() => null);
        if (loadedShop) loadedProducts = await listProducts(id).catch(() => loadedProducts);
      }
      setShop(loadedShop);
      setProducts(loadedProducts);
      // الشاشة تترسم دلوقتي خلاص: المحل والمنيو هما اللي العميل مستنيهم. باقي
      // الحاجات (شهادة، توثيق، حالة الفتح، مبيع، أيام، منطقة) بتيجي بعد كده
      // بالتوازي وكل واحدة بتحط نتيجتها لوحدها.
      //
      // قبل كده كانت خمس لفات متسلسلة ورا بعض (توثيق ← فتح ← مبيع ← أيام ←
      // منطقة)، وكل لفة بتستنى اللي قبلها: ٣.٦ ثانية على شبكة سريعة و٩.٤ على
      // شبكة موبايل، والمحتوى كله مستخبي ورا آخر لفة. الرقم ده اتقاس على ٣٩٠.
      setLoading(false);
      const shopId = loadedShop?.id ?? null;
      const shopZone = loadedShop?.zone_id ?? null;
      // حالة الشهادة الصحية: قراية منفصلة ومسامحة — فشلها = مفيش لافتة.
      if (shopId) {
        void shopHealthBlocks(shopId).then(setHealthBlocks);
      }
      // شارة «موثّق»: قراية منفصلة ومسامحة — لو فشلت الشارة تغيب وخلاص.
      if (shopId) {
        void verifiedShops([shopId])
          .then((set) => setVerified(set.has(shopId)))
          .catch(() => undefined);
      }
      // «مش عارف» (الدالة رجعت null أو وقعت) تفضل «مش عارف»: الشاشة ما تقولش
      // «مقفول» والزرار ما يتقفلش. السبب إن عطل واحد في الدالة كان بيقفل كل
      // المحلات في نفس اللحظة. بنسجّلها كاقتراح (مش «مشكلة») عشان نعرف إن الفحص
      // واقع من غير ما نضرب تنبيهات الأوبس في تليجرام على كل فتح صفحة.
      if (shopId) {
        void shopOpenNow(shopId)
          .then((state) => {
            setOpenNow(state);
            if (state === null) {
              void reportError({
                message: 'shop open state unknown',
                note: `shop=${shopId}`,
                source: 'auto',
                type: 'suggestion',
              }).catch(() => undefined);
            }
          })
          .catch(() => setOpenNow(null));
      }
      void shopProductSold(id).then(setSold).catch(() => undefined);
      if (loadedShop?.seller_kind === 'home_kitchen') {
        void todayRows(loadedProducts.map((product) => product.id)).then(setDayRows).catch(() => undefined);
        // عنوان البيت ما بيتطبعش لعميل: المنطقة بس. العنوان الكامل بيروح
        // للمندوب اللي شايل الأوردر، والحل الدائم في ملف الشروط (الجدول الخاص).
        if (shopZone) void zoneName(shopZone).then(setAreaName).catch(() => undefined);
      }
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, [id, authLoading, session]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if ((authLoading && !session) || loading) return <Loading />;
  if (!shop) {
    return (
      <Screen header={<AppBar onBack={() => router.back()} />}>
        <Note tone="danger">{t('shopUnavailable')}</Note>
      </Screen>
    );
  }

  const available = products.filter((product) => product.is_available);
  const featured = available.slice(0, 2);
  const rest = available.slice(2);
  const inBasket = basket.shopOrder.includes(shop.id);
  const full = !inBasket && basket.shopCount >= 3;

  return (
    <Screen
      header={<AppBar title={shop.name} onBack={() => router.back()} />}
      footer={
        basket.count > 0 ? (
          <Btn
            label={`${t('basket')} · ${count('items', basket.count)} · ${egp(basket.subtotalCents)}`}
            onPress={() => router.push('/basket')}
          />
        ) : undefined
      }>
      {/* صفحة المحل بشكل بوستر: هوية المحل فوق، وبعدها المميز، وبعدها المنيو */}
      <View style={{ backgroundColor: color.surface, borderRadius: 24, borderWidth: 1, borderColor: color.line, overflow: 'hidden' }}>
        <View style={{ backgroundColor: color.primarySoft, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 12, fontWeight: '800', color: color.primaryDark }}>
            {isHomeKitchen(shop) && !healthBlocks ? 'أكل بيتي · ' : ''}
            {healthBlocks
              ? 'مش بياخد أوردرات دلوقتي'
              : openNow === null
                ? 'مش عارفين لو مفتوح دلوقتي'
                : openNow
                  ? 'مفتوح دلوقتي · بيستقبل طلبات'
                  : 'مقفول دلوقتي'}
          </Text>
          {/* العمود بيتخزن باسم إنجليزي (restaurant، grocery). اللي بيتطبع على
              صفحة المحل لازم يكون الاسم العربي اللي بنقوله في كل حتة. */}
          {/* مطبخ بيتي مالوش فئة مطعم: الشيب بيقول اللي هي عليه، بنفس كلمة
              اللافتة اللي فوق، عشان العميل ما يفتكرش إنه فتح محل تاني. */}
          {isHomeKitchen(shop) ? (
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.primaryDark }}>أكل بيتي</Text>
          ) : shop.category ? (
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.primaryDark }}>
              {SHOP_CATEGORIES.find((c) => c.id === shop.category)?.ar ?? ''}
            </Text>
          ) : null}
        </View>
        <View style={{ padding: 16, gap: 14 }}>
          <View style={[row, { alignItems: 'center', gap: 14 }]}>
            {shop.logo_url ? (
              <Image source={{ uri: shop.logo_url }} style={{ width: 64, height: 64, borderRadius: 20 }} />
            ) : (
              <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: color.ink, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="store" size={28} color={color.bg} />
              </View>
            )}
            <View style={{ flex: 1, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text style={{ fontSize: 22, fontWeight: '800', color: color.ink }} numberOfLines={2}>{shop.name}</Text>
                {verified ? <Badge label={t('verifiedShop')} tone="ok" /> : null}
              </View>
              <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }} numberOfLines={1}>
                {isHomeKitchen(shop) ? areaLine(areaName) : shop.address_text}
              </Text>
            </View>
          </View>
          <View style={[row, { gap: 10 }]}>
            {/* التحضير الافتراضي بتاع المحل مالوش لازمة عند مطبخ بيتي: كل أكلة
                عليها رقمها، ورقم عام فوقهم بيبقى رقمين لمسألة واحدة. */}
            {isHomeKitchen(shop) || isHomeGoods(shop) ? null : (
              <View style={{ flex: 1, backgroundColor: color.surfaceAlt, borderRadius: 14, paddingVertical: 10, alignItems: 'center', gap: 2 }}>
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: color.faint }}>التحضير</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{shop.prep_minutes} د</Text>
              </View>
            )}
            <View style={{ flex: 1, backgroundColor: color.surfaceAlt, borderRadius: 14, paddingVertical: 10, alignItems: 'center', gap: 2 }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: color.faint }}>
                {isHomeGoods(shop) ? 'الحاجات' : 'الأصناف'}
              </Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{available.length}</Text>
            </View>
            <View style={{ flex: 1, backgroundColor: color.surfaceAlt, borderRadius: 14, paddingVertical: 10, alignItems: 'center', gap: 2 }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: color.faint }}>التوصيل</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>لحد الباب</Text>
            </View>
          </View>
        </View>
      </View>

      {/* لافتة الشهادة الصحية فوق المنيو، مش تحته: العميل لازم يشوفها قبل
          ما يدوس «أضف للسلة». ونص الحالة اللي فوق بيقول نفس الحقيقة. */}
      {healthBlocks && !isHomeGoods(shop) ? (
        <Note tone="danger">الشهادة الصحية خلصت، فالمطبخ مش بياخد أوردرات دلوقتي. تقدر تشوف المنيو، والإضافة للسلة مقفولة.</Note>
      ) : null}

      {available.length > 0 ? (
        <>
          <SectionTitle>مميز عندهم</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {featured.map((product) => {
              const quantity = basket.quantityOf(product.id);
              const home = isHomeKitchen(shop);
              const meal = home ? mealState(product, dayRows[product.id], openNow !== false) : null;
              const blocked = ownShop || full || openNow === false || healthBlocks || (meal ? !meal.orderable : false);
              return (
                <View key={`tile-${product.id}`} style={{ width: '48%', backgroundColor: color.surface, borderRadius: 18, borderWidth: 1, borderColor: color.line, overflow: 'hidden' }}>
                  {product.image_url ? (
                    <Image source={{ uri: product.image_url }} style={{ width: '100%', height: 96 }} />
                  ) : (
                    // مكان الصورة من غير صورة: رمز صورة صغير، مش أول حرف من الاسم
                    // بحجم ٣٠. صف أصناف من غير صور كان بيطلع حروف ضخمة.
                    <View style={{ width: '100%', height: 96, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="image" size={34} color={color.primaryDark} stroke={1.7} />
                    </View>
                  )}
                  <View style={{ padding: 10, gap: 6, flex: 1 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: color.ink, minHeight: 38 }} numberOfLines={2}>{product.name}</Text>
                    <ProductPrice product={product} size={13} />
                    {/* شارات الإشارات ليها مكان محجوز، عشان زرار الإضافة يفضل على نفس السطر في الكارتين */}
                    <View style={{ minHeight: 22, justifyContent: 'flex-start' }}>
                      <ProductBadges product={product} sold={sold[product.id]} />
                    </View>
                    {home ? (
                      <>
                        <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted }}>{`بتتحضر في ${productPrepMinutes(product, shop)} دقيقة`}</Text>
                        {meal?.line ? <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.ink }}>{meal.line}</Text> : null}
                        {meal?.orderable ? <Text style={{ fontSize: 11, fontWeight: '600', color: color.faint }}>{cookDaysText(product.cook_days)}</Text> : null}
                      </>
                    ) : null}
                    <View style={{ marginTop: 'auto' }}>
                      {quantity === 0 ? (
                        <Btn
                          label={meal && !meal.orderable ? 'مش متاحة النهاردة' : ownShop ? 'محلك' : full ? t('basketIsFull') : t('addToBasket')}
                          small
                          disabled={blocked}
                          onPress={() => basket.addLine(product, shop)}
                        />
                      ) : (
                        <View style={[row, { alignItems: 'center', justifyContent: 'space-between' }]}>
                          <Btn label="−" kind="ghost" small onPress={() => basket.setQuantity(product.id, quantity - 1)} />
                          <Text style={{ fontSize: 15, fontWeight: '800' }}>{quantity}</Text>
                          <Btn label="+" kind="ghost" small onPress={() => basket.setQuantity(product.id, quantity + 1)} />
                        </View>
                      )}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
          {rest.length > 0 ? <SectionTitle>{isHomeGoods(shop) ? 'باقي الحاجات' : 'باقي المنيو'}</SectionTitle> : null}
        </>
      ) : null}

      {/* رسالة واحدة، من حالة السيرفر بس. كان فيه اتنين: واحدة بتقرا عمود
          `shops.is_open` وواحدة بتقرا المواعيد، فالمحل اللي قافل بمواعيده كان
          بياخد «مقفول» من واحدة و«مفتوح» من التانية. */}
      {openNow === false ? (
        <Note tone="danger">
          {isHomeGoods(shop)
            ? 'البائع مقفول دلوقتي، فمش بيستقبل طلبات جديدة. تقدر تشوف الحاجات، والإضافة للسلة مقفولة.'
            : 'المحل مقفول دلوقتي، فمش بيستقبل طلبات جديدة. تقدر تشوف المنيو، والإضافة للسلة مقفولة.'}
        </Note>
      ) : null}
      {full ? <Note>{t('basketFullNote')}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
      {ownShop ? <Note tone="warn">ده محلك انت. مينفعش تطلب منه، بس تقدر تطلب من أي محل تاني.</Note> : null}

      {products.filter((product) => product.is_available).length === 0 ? (
        <P muted style={text}>
          {t('noItems')}
        </P>
      ) : null}

      {rest
        .map((product) => {
          const quantity = basket.quantityOf(product.id);
          const home = isHomeKitchen(shop);
          const meal = home ? mealState(product, dayRows[product.id], openNow !== false) : null;
          const blocked = ownShop || full || openNow === false || healthBlocks || (meal ? !meal.orderable : false);
          // الأكلة اللي مش متاحة النهاردة زرارها بيتحط تحت السطر، مش جنبه: الاسم
          // والوقت وحال الأكلة محتاجين العرض كله، والزرار الطويل كان بيزنقهم في
          // عمود ضيق فتتقسم الكلام على تلات سطور.
          const mealBlocked = Boolean(meal && !meal.orderable);
          return (
            <Card key={product.id}>
              <View style={{ gap: 10 }}>
              <View style={[row, { gap: 12, alignItems: 'center' }]}>
                {product.image_url ? (
                  <Image source={{ uri: product.image_url }} style={{ width: 56, height: 56, borderRadius: 12 }} />
                ) : (
                  <ProductTile product={product} size={56} />
                )}
                <View style={{ flex: 1, gap: 4 }}>
                  <H2 style={text}>{product.name}</H2>
                  {product.description ? (
                    <P muted style={text}>
                      {product.description}
                    </P>
                  ) : null}
                  <ProductPrice product={product} />
                  <ProductBadges product={product} sold={sold[product.id]} />
                  {home ? (
                    <>
                      <P muted style={text}>{`بتتحضر في ${productPrepMinutes(product, shop)} دقيقة`}</P>
                      {meal?.line ? <P muted style={text}>{meal.line}</P> : null}
                      {meal?.orderable ? <P muted style={text}>{cookDaysText(product.cook_days)}</P> : null}
                    </>
                  ) : null}
                </View>
                {quantity === 0 && !mealBlocked ? (
                  <Btn
                    label={ownShop ? 'محلك' : full ? t('basketIsFull') : t('addToBasket')}
                    small
                    disabled={blocked}
                    onPress={() => basket.addLine(product, shop)}
                  />
                ) : quantity === 0 ? null : (
                  <View style={[row, { alignItems: 'center', gap: 4 }]}>
                    <Btn label="−" kind="ghost" small onPress={() => basket.setQuantity(product.id, quantity - 1)} />
                    <Text style={{ fontSize: 16, fontWeight: '700', minWidth: 20, textAlign: 'center' }}>
                      {quantity}
                    </Text>
                    <Btn label="+" kind="ghost" small onPress={() => basket.setQuantity(product.id, quantity + 1)} />
                  </View>
                )}
              </View>
              {mealBlocked && quantity === 0 ? (
                <Btn label="مش متاحة النهاردة" small disabled onPress={() => basket.addLine(product, shop)} />
              ) : null}
              </View>
            </Card>
          );
        })}

      {basket.count > 0 ? (
        <Pressable onPress={() => router.push('/basket')}>
          <P muted style={text}>
            {t('openBasket')} ←
          </P>
        </Pressable>
      ) : null}
    </Screen>
  );
}
