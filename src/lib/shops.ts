import { supabase } from './supabase';
import { normalizePhone } from './phone';
import { clearShortCache, shared } from './memo';

export type Zone = {
  id: string;
  name: string;
  center_lat: number;
  center_lng: number;
  radius_m: number;
  max_shops_per_order: number;
  max_cash_basket_cents: number;
  opens_at: string;
  closes_at: string;
};

/**
 * الأعمدة اللي العميل بيقراها من صف المحل. النقطة (lat/lng) مش منهم: عنوان
 * البيت ونقطته مكانهم جدول shop_private، والعميل ما بيقراهمش من الصف خالص.
 */
const SHOP_COLS =
  // العنوان رجع للـselect بعد 0183: 0187 سحبت رقم المحفظة بس، والعنوان قراية
  // عادية، والمطبخ البيتي محروس في الصف نفسه (عنوانه اسم المنطقة مش الشارع).
  // التليفون مش هنا: مفيش شاشة عميل بتعرضه، والأوبس بتاخده من RPC بتاعها.
  // ورقم المحفظة مش هنا: صاحبه بياخده من my_shop_private، والعميل من snapshot
  // الفاتورة. والنقطة (lat/lng) عمرها ما كانت في الصف ده.
  'id, zone_id, name, logo_url, address_text, prep_minutes, is_open, external_url, category, review_status, seller_kind, created_at, updated_at';

export type Shop = {
  id: string;
  zone_id: string;
  name: string;
  logo_url: string | null;
  /** التليفون مش في صف المحل اللي بيروح للعميل (0187): الأوبس بتاخده من RPC. */
  phone?: string | null;
  address_text?: string | null;
  /** النقطة مش بتيجي مع صف المحل للعميل؛ شاشات المحل بتاخدها من myShopPrivate. */
  lat?: number;
  lng?: number;
  prep_minutes: number;
  is_open: boolean;
  /** رقم المحفظة بييجي من my_shop_private لصاحبه، ومن الفاتورة للعميل — مش من صف المحل. */
  wallet_number?: string | null;
  external_url: string | null;
  category: string | null;
  /** مطعم ولا مطبخ بيتي. البيتي بيتعرض في نفس القايمة بلافتة «أكل بيتي». */
  seller_kind?: 'restaurant' | 'home_kitchen' | 'home_goods' | null;
};

export type Product = {
  id: string;
  shop_id: string;
  category: string | null;
  name: string;
  description: string | null;
  price_cents: number;
  image_url: string | null;
  is_available: boolean;
  sort_order: number;
  /** Minutes to prepare this item. Null means the shop's own value. */
  prep_minutes: number | null;
  /** السعر قبل العرض. لو أكبر من السعر الحالي، الصفحة بتعرض القديم مشطوب. */
  compare_price_cents?: number | null;
  /** الكمية الباقية. null معناها المحل مش بيتابع الكمية. */
  stock_qty?: number | null;
  /** تحت الرقم ده بنقول «قرب يخلص». */
  low_stock_threshold?: number | null;
  /** أيام الأسبوع اللي الأكلة بتتطبخ فيها (0 = الأحد). فاضي = كل يوم. */
  cook_days?: number[] | null;
  /** آخر مرة المحل لمس السعر (مش أي تعديل على الصنف). بيحكم عرض السعر. */
  price_updated_at?: string | null;
};

/** The prep time that applies to an item: its own if the shop set one, else the shop's. */
export function productPrepMinutes(
  product: Pick<Product, 'prep_minutes'>,
  shop: Pick<Shop, 'prep_minutes'> & { seller_kind?: Shop['seller_kind'] },
): number {
  // بائع «حاجات من البيت» مش بيحضّر حاجة: صفر معناها «مفيش وعد تحضير»،
  // والسلة وشاشة الحاجة بيستخدموا الرقم ده مباشرة.
  if (shop.seller_kind === 'home_goods') return 0;
  return product.prep_minutes ?? shop.prep_minutes;
}

export type ShopMember = { shop_id: string; is_owner: boolean; shops: Shop | null };

export function currentUserId(): Promise<string | null> {
  return shared('uid', async () => {
    // الجلسة محفوظة على الجهاز: getSession مش بتروح للسيرفر. getUser() كانت
    // بتضيف رحلة شبكة كاملة قبل أي شاشة تحممّل بياناتها، وده أول حاجة في السلسلة.
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user?.id ?? null;
    if (id) return id;
    const { data: who } = await supabase.auth.getUser();
    return who.user?.id ?? null;
  });
}

export async function activeZone(): Promise<Zone | null> {
  const { data, error } = await supabase
    .from('zones')
    .select('id, name, center_lat, center_lng, radius_m, max_shops_per_order, max_cash_basket_cents, opens_at, closes_at')
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Zone | null) ?? null;
}

/**
 * هل الحساب اللي فاتح التطبيق حساب عرض (is_test)؟
 *
 * قايمة محلات العملاء بتتفلتر بيه. قبل كده كانت `.eq('is_test', false)`
 * وكل المحلات الموجودة متعلّمة is_test، فالنتيجة إن الرئيسية فاضية للكل —
 * حتى العميل الحقيقي. الفلتر بقى على حساب المشاهد: حساب العرض يشوف محلات
 * العرض، والعميل الحقيقي يشوف المحلات الحقيقية بس (وده اللي بيحفظ حاجز
 * ٠٢٧٩: عميل تجريبي ما يطلبش من محل حقيقي).
 */
export function viewerIsTest(): Promise<boolean> {
  return shared('isTestViewer', async () => {
    const uid = await currentUserId();
    if (!uid) return false;
    const { data, error } = await supabase.from('profiles').select('is_test').eq('id', uid).maybeSingle();
    if (error) return false;
    return Boolean((data as { is_test?: boolean } | null)?.is_test);
  });
}

/** The shops this account belongs to (a shop owner has exactly one for now). */
export function myShops(): Promise<Shop[]> {
  return shared('myShops', myShopsNow);
}

async function myShopsNow(): Promise<Shop[]> {
  const userId = await currentUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from('shop_members')
    .select(`shop_id, is_owner, shops(${SHOP_COLS})`)
    .eq('profile_id', userId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as ShopMember[])
    .map((row) => row.shops)
    .filter((shop): shop is Shop => Boolean(shop));
}

export type ShopPrivate = { shop_id: string; address_text: string | null; lat: number | null; lng: number | null; phone: string | null; wallet_number?: string | null };

/**
 * عنوان المحل ونقطته لمين بيشتغل فيه بس، من دالة على السيرفر بتتحقق من
 * العضوية. العميل ما بيقدرش يقرا العنوان ولا النقطة من صف المحل خلاص.
 */
export async function myShopPrivate(): Promise<ShopPrivate[]> {
  const { data, error } = await supabase.rpc('my_shop_private');
  if (error) return [];
  return (data ?? []) as ShopPrivate[];
}

export async function getShop(shopId: string): Promise<Shop | null> {
  const { data, error } = await supabase.from('shops').select(SHOP_COLS).eq('id', shopId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Shop | null) ?? null;
}

/**
 * اسم المنطقة اللي بيتطبع في سطر العنوان. مطبخ بيتي بيتعرض بالمنطقة بس، مش
 * بعنوان البيت. الاسم القصير (display_name) هو اللي بيتطبع لو موجود، لأن اسم
 * المنطقة الكامل بيقرا زي غلطة على الشاشة.
 */
export async function zoneName(zoneId: string | null | undefined): Promise<string | null> {
  if (!zoneId) return null;
  // العمود القصير بيوصل مع 0174. قبل ما يوصل، الاستعلام اللي بيطلبه بيرجع
  // خطأ عمود مش موجود، فبنسأل تاني بالاسم الكامل بس بدل ما السطر يفضل فاضي.
  const wide = await supabase.from('zones').select('name, display_name').eq('id', zoneId).maybeSingle();
  if (!wide.error) {
    const row = (wide.data as { name?: string | null; display_name?: string | null } | null) ?? null;
    return row?.display_name || row?.name || null;
  }
  const narrow = await supabase.from('zones').select('name').eq('id', zoneId).maybeSingle();
  if (narrow.error) return null;
  return ((narrow.data as { name?: string | null } | null)?.name ?? null) || null;
}

/**
 * سطر المنطقة اللي بيتطبع تحت اسم المحل. لو اسم المنطقة نفسه بيبدأ بحرف جر
 * («من المرج الجديدة للخانكة») ما ينفعش يتلزق فيه «منطقة »، لأن السطر بيطلع
 * «منطقة من المرج...» وده غلط في العربي. في الحالة دي الاسم بيتكتب لوحده.
 */
export function areaLine(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) return 'منطقة قريبة منك';
  if (/^(من|في|عند|ناحية)\s/.test(clean)) return clean;
  return `منطقة ${clean}`;
}

/**
 * محلات النطاق.
 *
 * قرار عبدالله (٢١ ديسمبر ٠٨:٠٢): **النطاق سعر مش حد** — مفيش سقف ٧ كم يمنع
 * الطلب من محل بعيد، والسعر بيتحسب بالمسافة فالعميل بيقرر. الفلتر اللي هنا
 * لسه بيفلتر بالنطاق، وده مؤقت لحد ما قايمة المحلات تتحوّل لصفحات: شيلان
 * الفلتر معناه تحميل منيو كل المحلات مرة واحدة.
 * التوزيع على المندوبين بيفضل بقاعدة الـ٢ كم اللي بتتوسع.
 */
export async function listZoneShops(zoneId: string): Promise<Shop[]> {
  // حساب العرض بيشوف محلات العرض، والعميل الحقيقي بيشوف المحلات الحقيقية.
  const test = await viewerIsTest();
  const { data, error } = await supabase
    .from('shops')
    // products!inner: المحل اللي منيو فاضي ما يظهرش للعميل خالص. محل معتمد
    // وفاتح وصفر منتجات كان بيظهر والعميل يدخله ومالوش حاجة يطلبها
    // («مطعم الهدى»). الفلتر هنا مش على الشاشة، فبيغطي أي طريق بيوصل
    // للقايمة، وبيغطي كمان الحالة اللي المنتجات كلها اتشالت بعد الاعتماد.
    .select(`${SHOP_COLS}, products!inner(id)`)
    .eq('zone_id', zoneId)
    .eq('products.is_available', true)
    // المحل اللي لسه ما اتوافقش عليه ما يظهرش للعملاء خالص: كان بيظهر
    // «مفتوح» وهو لسه في المراجعة وناقصه مستنداته.
    .eq('review_status', 'approved')
    // محل تجريبي (is_test) بيتشال من قايمة العملاء الحقيقيين بس: هو محل حقيقي في الداتابيز
    // وبيفضل شغال للأوبس ولصاحبه وللمندوب وللتصوير. القفل مش حل لأنه بيكدب على
    // حالة المحل. الفلتر بقى مطابق لنوع المشاهد (viewerIsTest).
    .eq('is_test', test)
    .order('is_open', { ascending: false })
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Shop[];
}

export type NewShop = {
  name: string;
  address_text: string;
  lat: number;
  lng: number;
  phone?: string | null;
  prep_minutes?: number;
  wallet_number?: string | null;
  external_url?: string | null;
  logo_url?: string | null;
};

/** Opens a shop for the signed-in shop account and makes it the owner. */
export async function createShop(input: NewShop): Promise<Shop> {
  const { data, error } = await supabase.rpc('create_my_shop', {
    p_name: input.name,
    p_address_text: input.address_text,
    p_lat: input.lat,
    p_lng: input.lng,
    // الرقم بيتطبع قبل ما يتبعت: الشاشة بتبعت اللي في الخانة زي ما هو، وخانة
    // اتكتب فيها الرقم مرتين خزّنت ٢٤ رقم (201000009995201000009995). التطبيع
    // هنا بيمنع أي رقم مشوّه إنه يوصل للصف، أياً كان اللي كتبه.
    p_phone: normalizePhone(input.phone ?? '') ?? null,
    p_prep_minutes: input.prep_minutes ?? 15,
    p_wallet_number: input.wallet_number ?? null,
    p_external_url: input.external_url ?? null,
    p_logo_url: input.logo_url ?? null,
  });
  if (error) throw new Error(error.message);
  return data as Shop;
}

/**
 * عنوان المحل ونقطته وتليفونه بيتحفظوا من هنا. العنوان ما بيتبعتش لصف المحل
 * مباشرة: مطبخ بيتي صفه العام مالوش غير اسم المنطقة، والكتابة المباشرة
 * بترفض (HOME_KITCHEN_ADDRESS_PRIVATE). الدالة بتحط العنوان الحقيقي في
 * shop_private واسم المنطقة في الصف العام.
 */
export async function saveShopAddress(
  shopId: string,
  input: { address_text: string; lat: number; lng: number; phone?: string | null },
): Promise<void> {
  clearShortCache();
  const { error } = await supabase.rpc('shop_save_my_address', {
    p_shop_id: shopId,
    p_address_text: input.address_text,
    p_lat: input.lat,
    p_lng: input.lng,
    // الرقم بيتطبع قبل ما يتبعت: الشاشة بتبعت اللي في الخانة زي ما هو، وخانة
    // اتكتب فيها الرقم مرتين خزّنت ٢٤ رقم (201000009995201000009995). التطبيع
    // هنا بيمنع أي رقم مشوّه إنه يوصل للصف، أياً كان اللي كتبه.
    p_phone: normalizePhone(input.phone ?? '') ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function updateShop(shopId: string, patch: Partial<Shop>): Promise<void> {
  clearShortCache();
  const { error } = await supabase.from('shops').update(patch).eq('id', shopId);
  if (error) throw new Error(error.message);
}

export async function listProducts(shopId: string): Promise<Product[]> {
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('shop_id', shopId)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Product[];
}

/** كام واحدة اتباعت من كل صنف في آخر أسبوع، من الأوردرات اللي اتسلّمت. */
export async function shopProductSold(shopId: string, days = 7): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc('shop_product_sold', { p_shop_id: shopId, p_days: days });
  if (error) return {};
  return (data ?? {}) as Record<string, number>;
}

export async function listProductsForShops(shopIds: string[]): Promise<Product[]> {
  if (shopIds.length === 0) return [];
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .in('shop_id', shopIds)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Product[];
}

export type ProductInput = {
  id?: string;
  shop_id: string;
  name: string;
  description: string | null;
  price_cents: number;
  image_url: string | null;
  is_available: boolean;
  category?: string | null;
  prep_minutes?: number | null;
  /** السعر قبل العرض. null معناها مفيش عرض. */
  compare_price_cents?: number | null;
  /** الكمية الباقية. null معناها المحل مش بيتابع الكمية. */
  stock_qty?: number | null;
  /** تحت الرقم ده بنقول «قرب يخلص». */
  low_stock_threshold?: number | null;
  /** أيام الطبخ لمطبخ بيتي: 0 = الحد ... 6 = السبت. null معناها كل يوم. */
  cook_days?: number[] | null;
};

export async function saveProduct(input: ProductInput): Promise<Product> {
  const row = {
    shop_id: input.shop_id,
    name: input.name,
    description: input.description,
    price_cents: input.price_cents,
    image_url: input.image_url,
    is_available: input.is_available,
    category: input.category ?? null,
    prep_minutes: input.prep_minutes ?? null,
    compare_price_cents: input.compare_price_cents ?? null,
    stock_qty: input.stock_qty ?? null,
    low_stock_threshold: input.low_stock_threshold ?? 5,
    // الأيام بتتبعت بس لما الشاشة تبعتاها، عشان تعديل صنف مطعم ما يمسحش أيامه.
    ...(input.cook_days !== undefined ? { cook_days: input.cook_days } : {}),
  };
  if (input.id) {
    const { data, error } = await supabase.from('products').update(row).eq('id', input.id).select('*').single();
    if (error) throw new Error(error.message);
    return data as Product;
  }
  const { data, error } = await supabase.from('products').insert(row).select('*').single();
  if (error) throw new Error(error.message);
  return data as Product;
}

export async function setProductAvailable(productId: string, isAvailable: boolean): Promise<void> {
  const { error } = await supabase.from('products').update({ is_available: isAvailable }).eq('id', productId);
  if (error) throw new Error(error.message);
}

export async function deleteProduct(productId: string): Promise<void> {
  const { error } = await supabase.from('products').delete().eq('id', productId);
  if (error) throw new Error(error.message);
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/jpeg',
};

/**
 * Uploads a picture from the phone into the shop's own folder in the
 * shop-media bucket, and returns the public URL to store on the row.
 * The storage rules only let a shop write inside <shop_id>/...
 */
/** نوع كل محل — عشان كلمة الصورة تتبع النوع (طبق للأكل، حاجة للحاجات). */
export async function shopKinds(ids: string[]): Promise<Record<string, Shop['seller_kind']>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return {};
  const { data, error } = await supabase.from('shops').select('id, seller_kind').in('id', unique);
  if (error) return {};
  const map: Record<string, Shop['seller_kind']> = {};
  for (const row of (data ?? []) as { id: string; seller_kind: Shop['seller_kind'] }[]) {
    map[row.id] = row.seller_kind;
  }
  return map;
}

export async function uploadShopImage(shopId: string, folder: 'logo' | 'items', uri: string): Promise<string> {
  const rawExt = (uri.split('?')[0].split('.').pop() ?? 'jpg').toLowerCase();
  const ext = MIME[rawExt] ? rawExt : 'jpg';
  const path = `${shopId}/${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const response = await fetch(uri);
  const body = await response.arrayBuffer();
  const { error } = await supabase.storage
    .from('shop-media')
    .upload(path, body, { contentType: MIME[ext], upsert: false });
  if (error) throw new Error(error.message);

  const { data } = supabase.storage.from('shop-media').getPublicUrl(path);
  return data.publicUrl;
}

export type ShopDayOrder = {
  code: string;
  order_status: string;
  stop_status: string;
  subtotal_cents: number;
  payment_method: 'cash' | 'wallet';
  payment_status: string;
  at: string;
};
export type ShopDayRefund = {
  code: string;
  amount_cents: number;
  at: string;
  customer_name: string | null;
  customer_phone: string | null;
};
export type ShopDay = {
  day_start: string;
  orders_count: number;
  sold_cents: number;
  refund_owed_count: number;
  refund_owed_cents: number;
  /** صافي النهاردة = اللي اتكسب ناقص اللي لسه يترجع للعميل (اتغير معناه في 0139). */
  net_cents: number;
  /** اللي المحل كسبه فعلاً: أوردرات اتسلّمت واتقفلت. */
  earned_cents?: number;
  earned_count?: number;
  /** لسه مستني موافقة المحل، وممكن يتلغى. */
  pending_cents?: number;
  pending_count?: number;
  /** المحل رفضه أو شاله، أو الأوردر اتلغى. */
  cancelled_cents?: number;
  cancelled_count?: number;
  orders: ShopDayOrder[];
  refunds: ShopDayRefund[];
};

/** What the shop sold today, with anything it still owes back taken off. */
export async function shopDay(shopId: string): Promise<ShopDay> {
  const { data, error } = await supabase.rpc('shop_day', { p_shop_id: shopId });
  if (error) throw new Error(error.message);
  return data as ShopDay;
}

/** تكلفة الصنف على صاحب المحل بس. اللي مش صاحب بترجعله قايمة فاضية. */
export type ShopCost = { product_id: string; cost_cents: number };

export async function shopCosts(): Promise<ShopCost[]> {
  const { data, error } = await supabase.from('product_costs').select('product_id, cost_cents');
  if (error) return [];
  return (data ?? []) as ShopCost[];
}

export async function saveShopCost(productId: string, costCents: number): Promise<void> {
  const { error } = await supabase
    .from('product_costs')
    .upsert({ product_id: productId, cost_cents: costCents }, { onConflict: 'product_id' });
  if (error) throw new Error(error.message);
}

/** مبيعات المحل النهاردة من المخزن: العدد والإيراد والتكلفة والمكسب وقيمة اللي فاضي. */
export type ShopStockDay = {
  day: string;
  sold_count: number;
  revenue_cents: number;
  cost_cents: number;
  profit_cents: number;
  stock_value_cents: number;
  low_stock: (string | { id?: string; name?: string })[] | null;
  /** التفصيل بين أوردرات التطبيق وبيع المحل. ناقص لحد ما السيرفر ينزّله. */
  app_qty?: number;
  app_revenue_cents?: number;
  app_cost_cents?: number;
  counter_qty?: number;
  counter_revenue_cents?: number;
  counter_cost_cents?: number;
};

export async function shopStockDay(shopId: string): Promise<ShopStockDay | null> {
  const { data, error } = await supabase.rpc('shop_stock_day', { p_shop_id: shopId });
  if (error) return null;
  return (data as ShopStockDay | null) ?? null;
}

/** بيعة على الكاشير: بتنقص العدد وتتسجل في يوم المحل. */
export async function counterSale(productId: string, quantity = 1): Promise<void> {
  const { error } = await supabase.rpc('shop_counter_sale', { p_product_id: productId, p_quantity: quantity });
  if (error) throw new Error(error.message);
}

/** هل الحساب ده صاحب المحل؟ التكلفة والمكسب بيظهروا لصاحبه بس. */
export async function isShopOwner(shopId: string): Promise<boolean> {
  const userId = await currentUserId();
  if (!userId) return false;
  const { data, error } = await supabase
    .from('shop_members')
    .select('is_owner')
    .eq('shop_id', shopId)
    .eq('profile_id', userId)
    .maybeSingle();
  if (error) return false;
  return Boolean((data as { is_owner?: boolean } | null)?.is_owner);
}

/** دور الحساب في المحل: صاحب المحل، مدير، أو كاشير. */
export type ShopRole = 'owner' | 'manager' | 'cashier';

/** الصلاحيات اللي صاحب المحل بيدّيها لكل شخص، مفتاح مفتاح. */
export type ShopPermission =
  | 'orders'
  | 'counter_sales'
  | 'stock_counts'
  | 'edit_products'
  | 'today_money'
  | 'cost_profit'
  | 'shop_details'
  | 'manage_staff';

export type ShopPermissions = Partial<Record<ShopPermission, boolean>>;

/** قالب ابتدائي: صاحب المحل بيعدّله قبل ما يحفظ. */
export const PRESET_CASHIER: ShopPermissions = { orders: true, counter_sales: true, stock_counts: true };
export const PRESET_MANAGER: ShopPermissions = {
  orders: true,
  counter_sales: true,
  stock_counts: true,
  edit_products: true,
  today_money: true,
  shop_details: true,
};

export type ShopStaff = {
  profile_id: string;
  name: string | null;
  phone: string | null;
  role: ShopRole;
  permissions?: ShopPermissions | null;
  created_at: string;
};

/** السيرفر لسه ما نزّلش دوال الموظفين: الشاشة بتقول كده بدل ما تفشل. */
export const STAFF_NOT_READY = 'STAFF_NOT_READY';

function staffMissing(message: string): boolean {
  return /shop_my_role|shop_staff_list|shop_staff_invite|shop_staff_update|shop_staff_remove|does not exist|schema cache/i.test(message);
}

export function myShopRole(shopId: string): Promise<ShopRole | null> {
  return shared(`role:${shopId}`, async () => {
    const { data, error } = await supabase.rpc('shop_my_role', { p_shop_id: shopId });
    if (error) return null;
    return ((data as ShopRole | null) ?? null) as ShopRole | null;
  });
}

export async function shopStaff(shopId: string): Promise<ShopStaff[]> {
  const { data, error } = await supabase.rpc('shop_staff_list', { p_shop_id: shopId });
  if (error) throw new Error(staffMissing(error.message) ? STAFF_NOT_READY : error.message);
  return (data ?? []) as ShopStaff[];
}

/** إدارة الموظفين مش بتتبعت في الـjson أبداً: السيرفر بيرفضها، وهي لصاحب المحل بس. */
function cleanPermissions(permissions: ShopPermissions): ShopPermissions {
  const next = { ...permissions };
  delete next.manage_staff;
  return next;
}

export async function inviteShopStaff(
  shopId: string,
  phone: string,
  role: ShopRole,
  permissions: ShopPermissions,
): Promise<void> {
  const { error } = await supabase.rpc('shop_staff_invite', {
    p_shop_id: shopId,
    p_phone: phone,
    p_role: role,
    p_permissions: cleanPermissions(permissions),
  });
  if (error) throw new Error(staffMissing(error.message) ? STAFF_NOT_READY : error.message);
}

export async function updateShopStaff(
  shopId: string,
  profileId: string,
  role: ShopRole,
  permissions: ShopPermissions,
): Promise<void> {
  const { error } = await supabase.rpc('shop_staff_update', {
    p_shop_id: shopId,
    p_profile_id: profileId,
    p_role: role,
    p_permissions: cleanPermissions(permissions),
  });
  if (error) throw new Error(staffMissing(error.message) ? STAFF_NOT_READY : error.message);
}

export async function removeShopStaff(shopId: string, profileId: string): Promise<void> {
  const { error } = await supabase.rpc('shop_staff_remove', { p_shop_id: shopId, p_profile_id: profileId });
  if (error) throw new Error(staffMissing(error.message) ? STAFF_NOT_READY : error.message);
}

/** صلاحيات الحساب في المحل زي ما السيرفر بيحسبها: الدور والصلاحيات الثمانية. */
export type MyShopPermissions = ShopPermissions & { role: ShopRole; is_owner: boolean };

export function myShopPermissions(shopId: string): Promise<MyShopPermissions | null> {
  return shared(`perms:${shopId}`, () => myShopPermissionsNow(shopId));
}

async function myShopPermissionsNow(shopId: string): Promise<MyShopPermissions | null> {
  const { data, error } = await supabase.rpc('shop_my_permissions', { p_shop_id: shopId });
  if (error || !data) return null;
  return data as MyShopPermissions;
}

/** كل محل الحساب عضو فيه، بصلاحياته — بيستخدمها سويتش «محلي» للعميل. */
export type MyShopEntry = { shop_id: string; name: string; role: ShopRole; permissions: ShopPermissions };

export async function myShopsList(): Promise<MyShopEntry[]> {
  const { data, error } = await supabase.rpc('my_shops');
  if (error || !data) return [];
  return (data as MyShopEntry[]) ?? [];
}

/**
 * المحلات اللي صاحبها عنده بطاقة مقبولة («موثّق»).
 * الحساب العادي ما يقدرش يقرا جدول documents (السياسة: صاحب المستند أو أوبس)،
 * فالدالة على السيرفر بترجّع boolean لكل محل وخلاص — مش المستند نفسه.
 * فشل القراية مش بيكسر الشاشة: الشارة تغيب، والباقي يشتغل.
 */
export async function verifiedShops(ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids.filter((id) => !!id))];
  if (unique.length === 0) return new Set();
  const { data, error } = await supabase.rpc('shops_verified', { p_ids: unique });
  if (error) return new Set();
  const rows = (data ?? []) as { shop_id: string; verified: boolean }[];
  return new Set(rows.filter((row) => row.verified).map((row) => row.shop_id));
}

/**
 * هل الحساب عضو في محل؟ — نفس النداء اللي كان الراوتر بيعمله بنفسه.
 *
 * ليه هنا: الراوتر كان بينادي `my_shops` جوه `_layout` عشان يقرر يوديه فين،
 * وده منطق بيانات في ملف الملاحة. الدالة بترجّع boolean واضح.
 */
export async function hasShopMembership(): Promise<boolean> {
  const { data } = await supabase.rpc('my_shops');
  return Array.isArray(data) && data.length > 0;
}

/**
 * هل الشهادة الصحية بتمنع المحل من استقبال أوردرات؟
 * قراية مسامحة: أي فشل = false (مفيش لافتة)، زي ما الشاشة كانت بتعمل بالحرف.
 */
export async function shopHealthBlocks(shopId: string): Promise<boolean> {
  try {
    const { data } = await supabase.rpc('shop_health_certificate', { p_shop_id: shopId });
    const row = data as { required?: boolean; accepts_orders?: boolean } | null;
    return Boolean(row?.required) && row?.accepts_orders === false;
  } catch {
    return false;
  }
}
