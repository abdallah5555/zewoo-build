import { useCallback, useEffect, useRef, useState } from 'react';
import { BiometricSetting } from '../../src/components/BiometricSetting';
import { VersionFoot } from '../../src/components/VersionFoot';
import { APK_URL } from '../../src/components/DownloadPage';
import { displayAccount } from '../../src/lib/phone';
import { AppState, Image, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, Chip, Empty, Field, H1, H2, IconTile, ListRow, Loading, Note, P, Screen, SectionTitle, Tap } from '../../src/components/ui';
import { HelpLink } from '../../src/components/HelpLink';
import { RoleTabs } from '../../src/components/RoleTabs';
import { NudgeCard } from '../../src/components/NudgeCard';
import { Icon } from '../../src/components/Icon';
import { useAuth } from '../../src/lib/auth';
import type { SavedAddress } from '../../src/lib/addresses';
import { useBasket } from '../../src/lib/basket';
import { egp, latinDigits } from '../../src/lib/format';
import { DeleteAccount } from '../../src/components/DeleteAccount';
import { useI18n } from '../../src/lib/i18n';
import { distinctByPhoto } from '../../src/lib/offerRow';
import { readableDbError } from '../../src/lib/messages';
import { ItemFeed } from '../../src/components/ItemFeed';
import { AdCarousel } from '../../src/components/AdCarousel';
import { hoursLine } from '../../src/lib/zone';
import type { MyShopEntry } from '../../src/lib/shops';
import { openBadge } from '../../src/lib/shopHours';
import { SHOP_CATEGORIES } from '../../src/lib/review';
import { isHomeGoods, isHomeKitchen } from '../../src/lib/homeKitchen';
import { homeEmptyState } from '../../src/lib/customerState';
import { color, radius, shadow, space, type as T } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';
import type { Product, Shop, Zone } from '../../src/lib/shops';
import { cachedHomeFeed, homeFeed, invalidateHomeFeed } from '../../src/lib/homeFeed';
import { watchChanges } from '../../src/lib/realtime';
import { shopDeliveryFees } from '../../src/lib/deliveryFee';
import { priceText } from '../../src/lib/price';

export default function CustomerHome() {
  const { session, profile, signOut } = useAuth();
  const { t, text, row, ltr } = useI18n();
  const { count, subtotalCents, shopCount, address, setAddress } = useBasket();
  const addressText = address?.text?.trim() ?? '';
  // عنوان العميل على الصفحة الرئيسية: بيتحمّل من عناوينه المحفوظة، وبيتغيّر من
  // شيت هنا بدل ما نبعته للسلة الأول. السلة مكان الطلب، مش مكان العنوان.
  const [addrSheet, setAddrSheet] = useState(false);
  // الطلب الشغال: اللي طلب أكل وبيدخل التطبيق كل دقيقة لازم يشوف حالته أول
  // ما يفتح، مش يدوّر في تاب تالت. ده أول حاجة على الشاشة لو موجود.
  const [liveOrder, setLiveOrder] = useState<{ id: string; code: string | null; status: string } | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [addrLabel, setAddrLabel] = useState('');
  // العنوان اللي في السلة بيتقرا من الـref جوه التحميل، عشان تغييره ما يعملش
  // تحميل جديد للصفحة كلها. الحالة نفسها بتتحدث عادي على الشاشة.
  const addressRef = useRef(address);
  addressRef.current = address;
  const router = useRouter();
  // فلتر القسم: الكل / أكل بيتي / حاجات من البيت.
  const [homeFilter, setHomeFilter] = useState<'all' | 'home_kitchen' | 'home_goods'>('all');
  const [zone, setZone] = useState<Zone | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [verified, setVerified] = useState<Set<string>>(new Set());
  // حالة «مفتوح دلوقتي» لكل محل من السيرفر. محل مش موجود في الخريطة = مش عارفين،
  // مش «مفتوح». (الدالة على السيرفر بترجّع صف بقيمة null للي مش عارفينه،
  // وhomeFeed بتشيله — يعني الشارة «—» مش «مقفول».)
  const [openFlags, setOpenFlags] = useState<Map<string, boolean>>(new Map());
  // سعر التوصيل لكل محل من مسافة العميل، ومن نفس دالة التسعير. عنوان مش
  // معروف = مدى تقديري، ومكتوب جنبه إنه تقديري.
  const [fees, setFees] = useState<Map<string, number>>(new Map());
  const [feeRange, setFeeRange] = useState<{ min: number; max: number } | null>(null);
  const [tab, setTab] = useState<'shops' | 'items'>('shops');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [myShop, setMyShop] = useState<MyShopEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // الصفحة الرئيسية بتقرا كل حاجة من نداء واحد (`home_feed`, 0388): المحلات
  // والمنيو وحالة «مفتوح دلوقتي» و«موثّق» والعناوين والطلب الشغال والمحل
  // بتاعي. قبل كده كانوا ١٤ ريكوست، أهمهم متسلسل، وآخرهم بيبدأ بعد ١١ ثانية
  // على شبكة الموبايل. النداء الواحد بيرجّع نفس البيانات بنفس الفلاتر.
  const load = useCallback(async () => {
    try {
      setError(null);
      // البوابة (auth) بقت بتطلب نفس النداء ده وبتسيب البروفايل منه، فالرد
      // الطازة موجود في الكاش: الشاشة بترسم من غير رحلة تانية. لو الكاش قديم
      // أو مش موجود، بنطلب عادي.
      const feed = cachedHomeFeed(session?.user?.id ?? null) ?? (await homeFeed());
      setZone(feed.zone);
      setShops(feed.shops);
      setProducts(feed.products);
      setVerified(new Set(feed.verified));
      setOpenFlags(feed.open_now);
      setMyShop(feed.my_shops[0] ?? null);
      setLiveOrder(feed.live_order);
      setSavedAddresses(feed.addresses);
      const current = addressRef.current;
      if (!current && feed.addresses.length > 0) {
        const def = feed.addresses.find((row) => row.is_default) ?? feed.addresses[0];
        setAddress({ text: def.address_text, lat: def.lat, lng: def.lng });
        setAddrLabel(def.label);
      } else if (current) {
        const match = feed.addresses.find((row) => row.address_text === current.text);
        if (match) setAddrLabel(match.label);
      }
      // التوصيل: النقطة اللي الشاشة بتوريها، وإلا العنوان الافتراضي، وإلا مدى تقديري.
      const point = current
        ?? (feed.addresses.find((row) => row.is_default) ?? feed.addresses[0] ?? null);
      try {
        const quote = await shopDeliveryFees(
          point?.lat ?? null,
          point?.lng ?? null,
          feed.shops.map((shop) => shop.id),
        );
        setFees(quote.fees);
        setFeeRange(quote.range);
      } catch {
        setFees(new Map());
        setFeeRange(null);
      }
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, [setAddress, session?.user?.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // الكاش ٩٠ ثانية، فلازم حاجة تبطّله لما الداتا تتغيّر فعلًا: محل قفل أو فتح،
  // أو حالة أوردر. الاشتراك بيرجّع الكاش لصفر وبينادي تحميل جديد — يعني
  // الشاشة بتفضل طازة والنداء مش بيتكرر من غير سبب.
  // الريلتايم بيفصل في الخلفية وعلى الشبكة الضعيفة. الرجوع للواجهة بيعيد
  // القراءة: لو الكاش لسه طازة (أقل من ٩٠ ثانية) مش بينزل حاجة، ولو أقدم
  // بينزل من جديد.
  //
  // الاشتراك والاستماع بيتعملوا مرة واحدة: `load` بيتغير هويته مع كل رسمة،
  // ولو حطيناه في التبعيات كنا بنفتح قناة جديدة كل رسمة — والقناة الجديدة
  // بتعمل subscribe فبتسبب رسمة تانية، وده لوب بيقفل الشاشة. عشان كده
  // بنشاور على آخر `load` من ref بدل ما نربط الـeffect بيه.
  const loadRef = useRef(load);
  loadRef.current = load;
  const channelNameRef = useRef(`customer-home-${Math.random().toString(36).slice(2, 8)}`);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') loadRef.current();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    return watchChanges(
      channelNameRef.current,
      // المحلات بس: قفل/فتح محل حدث نادر، والاشتراك عليه رخيص. اشتراك على
      // جدول الطلبات كان هيبعت رسالة لكل أوردر في النظام.
      [{ table: 'shops' }],
      () => {
        invalidateHomeFeed();
        loadRef.current();
      },
    );
  }, []);

  if (loading) return <Loading />;

  const account = profile?.full_name?.trim() || displayAccount(session?.user.email) || '';
  const initial = account.trim().charAt(0) || 'د';
  // الحالة الفاضية بتتفرق: عنوان مش متحدّد ≠ مفيش محلات. الاتنين كانوا
  // بيدّوا نفس الرسالة، والعميل الجديد كان بيتقاله «مفيش محلات» وهو لسه
  // محدّدش عنوانه.
  const homeEmpty = homeEmptyState({ hasAddress: Boolean(addressText || savedAddresses.length > 0) });

  // المحل بتاع الحساب مش بيظهر له كعميل: المحل ما يطلبش من نفسه.
  const ownShopId = myShop?.shop_id ?? null;
  const visibleShops = ownShopId ? shops.filter((shop) => shop.id !== ownShopId) : shops;
  const visibleProducts = ownShopId ? products.filter((product) => product.shop_id !== ownShopId) : products;
  // الشيب بيتطبع بالعربي بس. أي فئة مش معروفة في القايمة بتتشال بدل ما تطلع
  // بالإنجليزي على شاشة العميل: home_food طلعت «home_food» لحد ما الفئة
  // نفسها اتضافت هنا.
  const categories = Array.from(
    new Set(
      visibleShops
        .map((shop) => (shop.category ?? '').trim())
        .filter((id) => SHOP_CATEGORIES.some((row) => row.id === id)),
    ),
  ).slice(0, 5);
  // «من البيت»: مطابخ ناس بتطبخ في بيتها. بتظهر مع المطاعم بس معلّمة،
  // والعميل يعرف إنها من بيت قبل ما يدوس (قراره ١٣ ديسمبر).
  const homeKitchens = visibleShops
    .filter((shop) => shop.seller_kind === 'home_kitchen' && shop.is_open === true)
    .slice(0, 10);
  // «حاجات من البيت»: ناس بتبيع حاجات من بيتها (مش أكل)، بنفس فكرة المطابخ.
  const homeGoods = visibleShops
    .filter((shop) => shop.seller_kind === 'home_goods' && shop.is_open === true)
    .slice(0, 10);

  const wanted = visibleShops.filter((shop) => {
    if (category && (shop.category ?? '').trim() !== category) return false;
    const needle = q.trim();
    return needle.length === 0 || shop.name.includes(needle);
  });
  // «مقفول» من السيرفر (shops_open_now) أو من العمود — أي إشارة إغلاق كفاية.
  // المنتج من محل مقفول مش نتيجة بحث صالحة: العميل يدوس عليه ويلاقي محل ما
  // بيستقبلش طلبات. المحل نفسه بيفضل في نتايج المحلات ببادج «مقفول دلوقتي».
  const closedShopIds = new Set(
    visibleShops
      .filter((shop) => shop.is_open === false || openBadge(openFlags.get(shop.id), t).tone === 'danger')
      .map((shop) => shop.id),
  );
  // البحث لازم يلاقي الصنف كمان مش اسم المحل بس. اللي بيدوّر على «كبدة» مش
  // عارف اسم المحل، ولما القايمة تفضل زي ما هي بيقفل التطبيق ويقول مفيش.
  const needle = q.trim();
  const matchedProducts = needle.length === 0
    ? []
    : visibleProducts.filter((product) => (product.name ?? '').includes(needle) && !closedShopIds.has(product.shop_id));
  const matchedShops = needle.length === 0 ? [] : visibleShops.filter((shop) => shop.name.includes(needle));
  const searching = needle.length > 0;
  // الأكتر مبيعاً وجديد بيرفعوا محل مقفول فوق كل حاجة — والعميل بيدوس
  // فيلاقيه مقفول. القرار: المحل المقفول يختفي من الرِيلين دول بس، ويفضل
  // ظاهر في تاب المحلات والبحث وبادج «مقفول دلوقتي». is_open مش معروف
  // (undefined) مش مقفول: بنشيل بس اللي قال صريح إنه مقفول.
  const sellableProducts = visibleProducts.filter((product) => !closedShopIds.has(product.shop_id));
  const best = sellableProducts.slice(0, 6);
  // العروض الحقيقية: صنف سعره أقل من سعره قبل العرض. قبل كده البلوك كان
  // بيعرض إعلانات بس، فكان بيقول «مفيش عرض» ومحل عنده عرض شغال.
  const onOffer = visibleProducts
    .filter((product) => Number(product.compare_price_cents ?? 0) > product.price_cents && product.is_available !== false)
    .slice(0, 6);
  const fresh = sellableProducts.slice(-6).reverse();

  return (
    <Screen
      footer={
        <View style={{ gap: space.sm }}>
          {count > 0 ? (
            <Btn
              full
              icon="basket"
              label={`${t('basket')} · ${count} · ${egp(subtotalCents)}`}
              onPress={() => router.push('/basket')}
            />
          ) : null}
          <RoleTabs role="customer" active="home" />
        </View>
      }>
      {profile?.distributor_id ? (
        <Card onPress={() => router.push('/distributor' as never)}>
          <View style={[row, { alignItems: 'center', gap: space.sm }]}>
            <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="user" size={19} color={color.primaryDark} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[text, { fontWeight: '800', fontSize: 15 }]}>لوحة الموزّع</Text>
              <Text style={[text, { fontSize: 12, color: color.muted }]}>الناس اللي جبتهم ومستحقك</Text>
            </View>
            <Icon name="chevron" size={16} color={color.faint} />
          </View>
        </Card>
      ) : null}

      {liveOrder ? (
        <Card onPress={() => router.push(`/order/${liveOrder.id}` as never)}>
          <View style={[row, { alignItems: 'center', gap: space.sm }]}>
            <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="basket" size={19} color={color.primaryDark} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[text, { fontWeight: '800', fontSize: 15 }]}>
                {`طلبك الحالي${liveOrder.code ? ` · ${liveOrder.code}` : ''}`}
              </Text>
              <Text style={[text, { color: color.muted, fontSize: 12 }]}>
                {liveOrder.status === 'placed'
                  ? 'بنستنى المحل يرد — اضغط تتابع'
                  : liveOrder.status === 'confirmed'
                    ? 'المحل بيجهّز طلبك — اضغط تتابع'
                    : liveOrder.status === 'ready'
                      ? 'طلبك جاهز ومستني مندوب — اضغط تتابع'
                      : 'المندوب في السكة — اضغط تتابع'}
              </Text>
            </View>
            <Icon name="chevron" size={16} color={color.faint} />
          </View>
        </Card>
      ) : null}

      {myShop ? (
        <Card onPress={() => router.push('/orders' as never)}>
          <View style={[row, { alignItems: 'center', gap: space.sm }]}>
            <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="store" size={19} color={color.primaryDark} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[text, { fontWeight: '800', fontSize: 15 }]}>{`محلي · ${myShop.name}`}</Text>
              <Text style={[text, { color: color.muted, fontSize: 12 }]}>إنت شغال في المحل ده كمان. ادخل على جانب المحل من هنا.</Text>
            </View>
            <Icon name="chevron" size={16} color={color.faint} />
          </View>
        </Card>
      ) : null}

      <View style={[styles.top, row]}>
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={[styles.hello, text]}>التوصيل إلى</Text>
          {/* عميل جديد مفيهوش عنوان محفوظ: الشيت كان بيفتح فاضي ومالوش أي رد فعل
              محسوس. دلوقتي بيروح لشاشة العناوين اللي بتشرح الخطوة وبتوديه للسلة. */}
          <Tap
            onPress={() => (savedAddresses.length === 0 ? router.push('/addresses' as never) : setAddrSheet(true))}
            accessibilityLabel="غيّر عنوان التوصيل">
            <Text style={[styles.name, text]} numberOfLines={1}>
              {addressText ? (addrLabel ? `${addrLabel} · ${addressText}` : addressText) : 'اضغط تحدد عنوانك'}
            </Text>
          </Tap>
        </View>
        <Tap onPress={() => router.push('/basket')} accessibilityLabel={t('basket')}>
          <View style={styles.basketBtn}>
            <Icon name="basket" size={21} color={color.ink} />
            {count > 0 ? (
              <View style={styles.dot}>
                <Text style={styles.dotText}>{count}</Text>
              </View>
            ) : null}
          </View>
        </Tap>
      </View>

      <Field label="دوّر على محل أو حاجة" value={q} onChangeText={setQ} placeholder="اسم محل أو حاجة" />

      {/* بانر صغير مش صفحة: اللي فاتح من المتصفح يلاقي التطبيق قدامه،
          ولينك التنزيل سطر واحد تحتيه. الجذر نفسه بقى بيفتح الشاشة دي. */}
      {Platform.OS === 'web' ? (
        <Tap
          onPress={() => {
            if (typeof window !== 'undefined') window.open(APK_URL, '_blank');
          }}
          accessibilityLabel="نزّل التطبيق">
          <P muted style={text}>بتفتح من المتصفح؟ نزّل التطبيق على الموبايل ←</P>
        </Tap>
      ) : null}

      {searching ? (
        <Card>
          <H2 style={text}>{`نتايج «${needle}»`}</H2>
          {matchedProducts.length === 0 && matchedShops.length === 0 ? (
            <P muted style={text}>
              {`مفيش حاجة اسمها «${needle}» في المحلات اللي فاتحة دلوقتي. جرّب كلمة تانية، أو شوف المحلات كلها تحت.`}
            </P>
          ) : null}
          {matchedProducts.slice(0, 8).map((product) => (
            <Tap key={product.id} onPress={() => router.push(`/shop/${product.shop_id}` as never)}>
              <View style={[styles.shopCard, row]}>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={[styles.shopName, text]} numberOfLines={1}>
                    {product.name}
                  </Text>
                  <Text style={[styles.shopMeta, text]}>
                    {visibleShops.find((shop) => shop.id === product.shop_id)?.name ?? ''}
                  </Text>
                </View>
                <Badge label={priceText(product)} tone="chip" />
              </View>
            </Tap>
          ))}
          {matchedShops.slice(0, 6).map((shop) => (
            <Tap key={shop.id} onPress={() => router.push(`/shop/${shop.id}` as never)}>
              <View style={[styles.shopCard, row]}>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.shopName, text]} numberOfLines={1}>
                      {shop.name}
                    </Text>
                    {verified.has(shop.id) ? <Badge label={t('verifiedShop')} tone="ok" /> : null}
                  </View>
                  <Text style={[styles.shopMeta, text]}>
                    {isHomeKitchen(shop)
                      ? 'أكل بيتي'
                      : isHomeGoods(shop)
                        ? 'حاجات من البيت'
                        : t('prepMinutes', { n: shop.prep_minutes })}
                  </Text>
                </View>
              {(() => {
                // الشارة من حالة السيرفر بس (`shops_open_now`). القراية من عمود
                // `shops.is_open` اتشالت: العمود مفتوح/مقفول بالإيد، والمواعيد
                // بتقفل المحل من غير ما العمود يتغير، فكانت الشارة بتقول «مفتوح»
                // والمحل مش بيستقبل طلبات.
                const badge = openBadge(openFlags.get(shop.id), t);
                return <Badge label={badge.label} tone={badge.tone} />;
              })()}
              </View>
            </Tap>
          ))}
        </Card>
      ) : null}

      <View style={[styles.quick, row]}>
        <Tap onPress={() => router.push('/buy-for-me')} style={{ flex: 1 }}>
          <View style={styles.bigPrimary}>
            <Text style={styles.bigTitleLight}>روح اطلبلي</Text>
            <Text style={styles.bigSubLight}>من أي محل، حتى لو مش مسجل</Text>
          </View>
        </Tap>
        <Tap onPress={() => router.push('/parcel')} style={{ flex: 1 }}>
          <View style={styles.bigGhost}>
            <Text style={styles.bigTitle}>وصلي</Text>
            <Text style={styles.bigSub}>ابعت طرد من مكان لمكان</Text>
          </View>
        </Tap>
      </View>

      {/* المنيو: كل خدمة وكل قسم في شاشة واحدة، بدل ما الشخص يعرف الطرق. */}
      <Tap onPress={() => router.push('/menu' as never)}>
        <View style={[styles.shopCard, row]}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[styles.shopName, text]}>المنيو</Text>
            <Text style={[styles.shopMeta, text]}>كل الخدمات والأقسام في مكان واحد</Text>
          </View>
          <Badge label="افتح" tone="chip" />
        </View>
      </Tap>

      <HelpLink slug="customer-how-order" text="مش عارف تطلب إزاي؟" />

      {/* الصفين دول كانوا تحت بعض من غير عنوان، و«الكل» و«أكل بيتي» متكررين
          فيهم، فكانوا بيبانوا قايمة واحدة بايظة. لكل صف عنوان بيقول هو بيفلتر
          إيه: الأقسام (قايمة المحلات) ولا «من البيت» (المطابخ والحاجات). */}
      {categories.length > 0 ? (
        <>
        <Text style={[T.small, text, { color: color.muted, fontWeight: '700' }]}>الأقسام</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, row]}>
          <Chip label="الكل" active={category === null} onPress={() => setCategory(null)} />
          {categories.map((name) => (
            <Chip
              key={name}
              label={SHOP_CATEGORIES.find((row) => row.id === name)?.ar ?? ''}
              active={category === name}
              onPress={() => setCategory(category === name ? null : name)}
            />
          ))}
        </ScrollView>
        </>
      ) : null}

      {error ? <Note tone="danger">{error}</Note> : null}

      <NudgeCard role="customer" />

      {homeKitchens.length > 0 || homeGoods.length > 0 ? (
        <>
        <Text style={[T.small, text, { color: color.muted, fontWeight: '700' }]}>من البيت</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }}>
          <Chip label="الكل" active={homeFilter === 'all'} onPress={() => setHomeFilter('all')} />
          <Chip label="أكل بيتي" active={homeFilter === 'home_kitchen'} onPress={() => setHomeFilter('home_kitchen')} />
          <Chip label="حاجات من البيت" active={homeFilter === 'home_goods'} onPress={() => setHomeFilter('home_goods')} />
        </ScrollView>
        </>
      ) : null}

      {homeFilter !== 'home_goods' && homeKitchens.length > 0 ? (
        <>
          <SectionTitle>من البيت · أكل بيتي</SectionTitle>
          <P muted style={text}>مطابخ ناس بتطبخ في بيتها. التوصيل زي أي محل، ووقت التحضير هو اللي بيتوعد بيه.</P>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            {homeKitchens.map((shop) => (
              <Tap key={shop.id} onPress={() => router.push(`/shop/${shop.id}` as never)}>
                <View style={styles.homeCard}>
                  {shop.logo_url ? (
                    <Image source={{ uri: shop.logo_url }} style={styles.homePhoto} />
                  ) : (
                    <View style={styles.homePhotoEmpty}>
                      <Text style={styles.homeLetter}>{shop.name.trim().charAt(0)}</Text>
                    </View>
                  )}
                  <Badge label="أكل بيتي" tone="ok" />
                  <Text style={[T.small, text, { fontWeight: '700' }]} numberOfLines={1}>{shop.name}</Text>
                  <Text style={{ fontSize: 10.5, fontWeight: '600', color: color.muted }} numberOfLines={1}>
                    {`بيتطبخ في ${shop.prep_minutes ?? 30} دقيقة`}
                  </Text>
                </View>
              </Tap>
            ))}
          </ScrollView>
        </>
      ) : null}

      {homeFilter !== 'home_kitchen' && homeGoods.length > 0 ? (
        <>
          <SectionTitle>حاجات من البيت</SectionTitle>
          <P muted style={text}>حاجات بيبيعها ناس من بيتهم. التوصيل زي أي محل.</P>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            {homeGoods.map((shop) => (
              <Tap key={shop.id} onPress={() => router.push(`/shop/${shop.id}` as never)}>
                <View style={styles.homeCard}>
                  {shop.logo_url ? (
                    <Image source={{ uri: shop.logo_url }} style={styles.homePhoto} />
                  ) : (
                    <View style={styles.homePhotoEmpty}>
                      <Text style={styles.homeLetter}>{shop.name.trim().charAt(0)}</Text>
                    </View>
                  )}
                  <Badge label="حاجات من البيت" tone="accent" />
                  <Text style={[T.small, text, { fontWeight: '700' }]} numberOfLines={1}>{shop.name}</Text>
                </View>
              </Tap>
            ))}
          </ScrollView>
        </>
      ) : null}

      {onOffer.length === 0 && best.length === 0 && fresh.length === 0 ? (
        <Card>
          <P style={text}>{homeEmpty.title}</P>
          {homeEmpty.cta === 'address' ? (
            <Btn label="حدّد عنوانك" onPress={() => router.push('/addresses' as never)} />
          ) : null}
        </Card>
      ) : null}
      {onOffer.length > 0 ? (
        <SectionTitle action={<Tap onPress={() => router.push('/offers' as never)}><View style={{ paddingVertical: 12, paddingHorizontal: 6 }}><Text style={[T.small, { color: color.primary }]}>كل العروض</Text></View></Tap>}>
          عروض النهاردة
        </SectionTitle>
      ) : null}
      {onOffer.length === 0 ? null : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {distinctByPhoto(onOffer).map((product) => {
            const before = Number(product.compare_price_cents ?? 0);
            const save = before > 0 ? Math.round(((before - product.price_cents) / before) * 100) : 0;
            return (
              <Tap key={product.id} onPress={() => router.push(`/shop/${product.shop_id}`)}>
                <View style={styles.productCard}>
                  {product.image_url ? (
                    <Image source={{ uri: product.image_url }} style={styles.productPhoto} />
                  ) : (
                    <View style={styles.productThumb}>
                      {/* حرف واحد على بيج فاضي بيتقري كصورة بايظة. اسم الطبق
                          نفسه، بهدوء، بيتقري كحاجة مقصودة ناقصة صورة. */}
                      <Text style={styles.productInitial} numberOfLines={2}>
                        {product.name.trim().split(/\s+/).slice(0, 2).join(' ')}
                      </Text>
                    </View>
                  )}
                  <Text style={[T.small, text, { fontWeight: '700' }]} numberOfLines={2}>{latinDigits(product.name)}</Text>
                  {/* عرضين لنفس الطبق بنفس السعر من محلين مختلفين بيبقوا
                      كارتين متطابقتين من غير اسم المحل، فالعميل ما يعرفش
                      إنهم محلين. الاسم بيفرقهم. */}
                  <Text style={{ fontSize: 10.5, fontWeight: '600', color: color.muted }} numberOfLines={1}>
                    {visibleShops.find((shop) => shop.id === product.shop_id)?.name ?? ''}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[T.small, text, { fontWeight: '700' }]}>{priceText(product)}</Text>
                    {before > 0 ? (
                      <Text style={[T.small, { color: color.muted, textDecorationLine: 'line-through' }]}>{egp(before)}</Text>
                    ) : null}
                  </View>
                  {save > 0 ? <Badge label={`وفّر ${save}٪`} tone="ok" /> : null}
                </View>
              </Tap>
            );
          })}
        </ScrollView>
      )}
      <AdCarousel slotKey="home_carousel" />

      {best.length > 0 ? <SectionTitle>الأكتر مبيعاً</SectionTitle> : null}
      {best.length === 0 ? null : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {best.map((product) => (
            <Tap key={product.id} onPress={() => router.push(`/shop/${product.shop_id}`)}>
              <View style={styles.productCard}>
                {product.image_url ? (
                  <Image source={{ uri: product.image_url }} style={styles.productPhoto} />
                ) : (
                  <View style={styles.productThumb}>
                    <Text style={styles.productInitial} numberOfLines={2}>
                      {product.name.trim().split(/\s+/).slice(0, 2).join(' ')}
                    </Text>
                  </View>
                )}
                <Text style={[T.small, text, { fontWeight: '700' }]} numberOfLines={2}>{latinDigits(product.name)}</Text>
                {/* الأكلة في الريل لازم تقول صاحبها. الاسم لوحده على سطر،
                    و«أكل بيتي» لوحدها على سطر تاني، لأن سطر واحد فيه الاتنين
                    بيتقص عند أضيق شاشة فالاسم يبقى مش مقروء. */}
                {isHomeKitchen(visibleShops.find((shop) => shop.id === product.shop_id)) ? (
                  <Text style={{ fontSize: 9.5, fontWeight: '800', color: color.primaryDark }} numberOfLines={1}>أكل بيتي</Text>
                ) : null}
                <Text style={{ fontSize: 10.5, fontWeight: '600', color: color.muted }} numberOfLines={1}>
                  {visibleShops.find((shop) => shop.id === product.shop_id)?.name ?? ''}
                </Text>
                <Text style={[T.small, text, { color: color.muted }]}>{priceText(product)}</Text>
              </View>
            </Tap>
          ))}
        </ScrollView>
      )}

      {fresh.length > 0 ? <SectionTitle>جديد</SectionTitle> : null}
      {fresh.length === 0 ? null : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {fresh.map((product) => (
            <Tap key={product.id} onPress={() => router.push(`/shop/${product.shop_id}`)}>
              <View style={styles.productCard}>
                {product.image_url ? (
                  <Image source={{ uri: product.image_url }} style={styles.productPhoto} />
                ) : (
                  <View style={styles.productThumb}>
                    <Text style={styles.productInitial} numberOfLines={2}>
                      {product.name.trim().split(/\s+/).slice(0, 2).join(' ')}
                    </Text>
                  </View>
                )}
                <Text style={[T.small, text, { fontWeight: '700' }]} numberOfLines={2}>{latinDigits(product.name)}</Text>
                {/* الأكلة في الريل لازم تقول صاحبها. الاسم لوحده على سطر،
                    و«أكل بيتي» لوحدها على سطر تاني، لأن سطر واحد فيه الاتنين
                    بيتقص عند أضيق شاشة فالاسم يبقى مش مقروء. */}
                {isHomeKitchen(visibleShops.find((shop) => shop.id === product.shop_id)) ? (
                  <Text style={{ fontSize: 9.5, fontWeight: '800', color: color.primaryDark }} numberOfLines={1}>أكل بيتي</Text>
                ) : null}
                <Text style={{ fontSize: 10.5, fontWeight: '600', color: color.muted }} numberOfLines={1}>
                  {visibleShops.find((shop) => shop.id === product.shop_id)?.name ?? ''}
                </Text>
                <Text style={[T.small, text, { color: color.muted }]}>{priceText(product)}</Text>
              </View>
            </Tap>
          ))}
        </ScrollView>
      )}

      <SectionTitle action={<Chip label={t('tabItems')} active={tab === 'items'} onPress={() => setTab(tab === 'items' ? 'shops' : 'items')} />}>
        المحلات
      </SectionTitle>

      {tab === 'items' ? (
        <ItemFeed shops={visibleShops} products={visibleProducts} maxShops={zone?.max_shops_per_order ?? 3} />
      ) : wanted.length === 0 ? (
        <Empty icon="store" title={t('noShops')} />
      ) : (
        // القسم ليه اسم، والاسم ده بيتقال في الشرح. الأكل البيتي بيقعد في نفس
        // القايمة تحت عنوانه، والمطاعم تحت عنوانها، فالشاشة بتقول الاسم اللي
        // الفيديو بيقوله بدل ما تكون قايمة واحدة من غير اسم.
        [
          { key: 'home', title: 'من البيت', shops: wanted.filter((shop) => isHomeKitchen(shop)) },
          { key: 'rest', title: 'مطاعم ومحلات', shops: wanted.filter((shop) => !isHomeKitchen(shop)) },
        ].map((group) =>
          group.shops.length === 0 ? null : (
            <View key={group.key} style={{ gap: 8 }}>
              <Text style={[T.small, text, { fontWeight: '800', color: color.ink, marginTop: 6 }]}>{group.title}</Text>
              {group.shops.map((shop) => (
          <Tap key={shop.id} onPress={() => router.push(`/shop/${shop.id}`)}>
            <View style={[styles.shopCard, row]}>
              {shop.logo_url ? (
                <Image source={{ uri: shop.logo_url }} style={styles.shopLogo} />
              ) : (
                <View style={[styles.shopLogo, styles.shopLogoEmpty]}>
                  {/* أيقونة محل محايدة بدل أول حرف: الحرف الكبير بيتقري غلط
                      (الـ«م» بتتقري P) ومش بيعرّف حد بحاجة، والأيقونة تقول
                      «ده محل لسه مالوش صورة» في أي لغة. */}
                  <Icon name="store" size={26} color={color.primaryDark} />
                </View>
              )}
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[styles.shopName, text]} numberOfLines={1}>
                  {shop.name}
                </Text>
                <Text style={[styles.shopMeta, text]}>
                  {isHomeKitchen(shop)
                    ? 'أكل بيتي'
                    : isHomeGoods(shop)
                      ? 'حاجات من البيت'
                      : t('prepMinutes', { n: shop.prep_minutes })}
                </Text>
                {/* رقم واحد من مسافة العميل الحقيقية، وعليه «تقريبي»: لو الطريق
                    اختلف في السلة العميل ما يتفاجئش. مفيش مدى ومفيش رقم ثابت. */}
                {fees.has(shop.id) ? (
                  <Text style={[styles.shopMeta, text, { color: color.primaryDark }]}>
                    {`التوصيل ${egp(fees.get(shop.id) ?? 0)}${address ? '' : ' · تقريبي'}`}
                  </Text>
                ) : null}
              </View>
              {(() => {
                // الشارة من حالة السيرفر بس (`shops_open_now`). القراية من عمود
                // `shops.is_open` اتشالت: العمود مفتوح/مقفول بالإيد، والمواعيد
                // بتقفل المحل من غير ما العمود يتغير، فكانت الشارة بتقول «مفتوح»
                // والمحل مش بيستقبل طلبات.
                const badge = openBadge(openFlags.get(shop.id), t);
                return <Badge label={badge.label} tone={badge.tone} />;
              })()}
            </View>
          </Tap>
              ))}
            </View>
          ),
        )
      )}
      <Modal visible={addrSheet} transparent animationType="fade" onRequestClose={() => setAddrSheet(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.35)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: color.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: space.lg, gap: space.sm }}>
            <H2 style={text}>توصل فين؟</H2>
            {savedAddresses.length === 0 ? (
              <P muted style={text}>
                لسه مفيش عنوان محفوظ. حدد عنوانك على الخريطة مرة واحدة وهيفضل محفوظ.
              </P>
            ) : null}
            {savedAddresses.map((row) => (
              <Tap
                key={row.id}
                onPress={() => {
                  setAddress({ text: row.address_text, lat: row.lat, lng: row.lng });
                  setAddrLabel(row.label);
                  setAddrSheet(false);
                }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 10, borderTopWidth: 1, borderTopColor: color.line }}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={[{ fontSize: 14, fontWeight: '800' }, text]}>{row.label}</Text>
                    <Text style={[{ fontSize: 12, color: color.muted }, text]} numberOfLines={2}>{row.address_text}</Text>
                  </View>
                  {row.is_default ? <Badge label="الافتراضي" tone="ok" /> : null}
                </View>
              </Tap>
            ))}
            <Btn label="عنوان جديد على الخريطة" kind="secondary" onPress={() => { setAddrSheet(false); router.push('/basket'); }} />
            <Btn label="تمام" kind="ghost" onPress={() => setAddrSheet(false)} />
          </View>
        </View>
      </Modal>
          <VersionFoot />
    </Screen>
  );
}

function QuickAction({ icon, label, onPress }: { icon: 'scooter' | 'store' | 'orders'; label: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} style={{ flex: 1 }}>
      <View style={styles.quickTile}>
        <IconTile name={icon} size={44} />
        <Text style={styles.quickLabel} numberOfLines={2}>
          {label}
        </Text>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  homeCard: {
    width: 150,
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.sm,
    gap: 6,
    alignItems: 'center',
  },
  homePhoto: { width: 60, height: 60, borderRadius: 30, backgroundColor: color.primarySoft },
  homePhotoEmpty: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  homeLetter: { ...T.h2, color: color.primaryDark },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { ...T.h2, color: color.primaryDark },
  hello: { ...T.caption, color: color.muted },
  name: { ...T.h2, color: color.ink },
  basketBtn: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.card,
  },
  dot: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotText: { color: color.white, fontSize: 11, fontWeight: '800' },
  zoneCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: color.surface,
    borderRadius: radius.md,
    padding: space.md,
    borderWidth: 1,
    borderColor: color.line,
  },
  zoneName: { ...T.bodyStrong, color: color.ink },
  zoneHours: { ...T.small, color: color.muted },
  quick: { gap: space.sm },
  quickTile: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    paddingVertical: space.md,
    paddingHorizontal: space.sm,
    alignItems: 'center',
    gap: space.sm,
    ...shadow.card,
  },
  quickLabel: { ...T.small, color: color.ink, textAlign: 'center', fontWeight: '600' },
  chips: { gap: space.sm },
  shopCard: {
    alignItems: 'center',
    gap: space.md,
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.md,
    ...shadow.card,
  },
  shopLogo: { width: 52, height: 52, borderRadius: 16 },
  shopLogoEmpty: { backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' },
  shopInitial: { ...T.h2, color: color.primaryDark },
  shopName: { ...T.h3, color: color.ink },
  shopMeta: { ...T.small, color: color.muted },
  account: { ...T.small, color: color.faint, textAlign: 'center' },
  bigPrimary: {
    backgroundColor: color.primary,
    borderRadius: radius.lg,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    gap: 2,
  },
  bigGhost: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.lineStrong,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    gap: 2,
  },
  bigTitleLight: { ...T.h2, color: color.white },
  bigSubLight: { ...T.caption, color: color.white, opacity: 0.92, letterSpacing: 0 },
  bigTitle: { ...T.h2, color: color.ink },
  bigSub: { ...T.caption, color: color.muted, letterSpacing: 0 },
  productCard: {
    // 108 كانت بتقص اسم الأكلة واسم صاحبها. 132 بتسيب سطرين للاسم وسطر
    // كامل للمصدر عند 360 بالعرض.
    width: 132,
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.sm,
    gap: 3,
    ...shadow.card,
  },
  productThumb: {
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: color.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // اسم الطبق في البلاسهولدر: صغير وهادي ووسط المربع، عشان يبان كحاجة
  // مقصودة مش كحرف ساقط من صورة.
  productInitial: { fontSize: 11, lineHeight: 14, fontWeight: '700' as const, color: color.warn, textAlign: 'center' as const, paddingHorizontal: 4 },
  productPhoto: { width: '100%', height: 62, borderRadius: radius.sm, backgroundColor: color.surfaceAlt },
});
