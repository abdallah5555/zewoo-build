import { supabase } from './supabase';
import type { Product } from './shops';
import type { MyShopEntry, Product, Shop, Zone } from './shops';
import type { SavedAddress } from './addresses';

/** الطلب الشغال: أقل حاجة الشاشة الرئيسية بتعرضها. */
export type LiveOrder = { id: string; code: string | null; status: string };

/**
 * صف البروفايل زي ما البوابة بتقراه (`PROFILE_COLUMNS` في auth.tsx).
 * مكتوب هنا بالشكل بس، عشان ما يبقاش فيه استيراد دائري بين الملفين.
 */
export type FeedProfile = {
  id: string;
  role: string;
  full_name: string | null;
  phone: string | null;
  number_confirmed: boolean;
  also_customer: boolean;
  distributor_id?: string | null;
};

export type HomeFeed = {
  profile: FeedProfile | null;
  zone: Zone | null;
  shops: Shop[];
  products: Product[];
  verified: string[];
  open_now: Map<string, boolean>;
  my_shops: MyShopEntry[];
  addresses: SavedAddress[];
  live_order: LiveOrder | null;
};

type RawFeed = {
  profile?: FeedProfile | null;
  zone?: Zone | null;
  shops?: Shop[] | null;
  products?: Product[] | null;
  verified?: string[] | null;
  open_now?: Record<string, boolean | null> | null;
  my_shops?: MyShopEntry[] | null;
  addresses?: SavedAddress[] | null;
  live_order?: LiveOrder | null;
};

/**
 * كل اللي الشاشة الرئيسية بتقراه، في رحلة واحدة.
 *
 * قبل كده: zones ← shops ← products ورا بعض، وجنبهم products/verified/
 * open_now/my_shops/orders/addresses — ١٤ ريكوست، أهمهم متسلسل، وآخر واحد
 * بيبدأ بعد ١١ ثانية على شبكة الموبايل. الدالة `home_feed` على السيرفر
 * بترجّع نفس البيانات بنفس الفلاتر في رد واحد (0388).
 *
 * الشكل اللي بترجّعه الدالة هو نفسه اللي الدوال القديمة بترجّعه، فالشاشة
 * ما بتتغيرش: بس بتقرا من مكان واحد.
 */
export async function homeFeed(options: { products?: boolean } = {}): Promise<HomeFeed> {
  const { data, error } = await supabase.rpc('home_feed', {
    // شاشة العروض مش محتاجة المنيو: نفس النداء بمنتجاته وشوية بيانات أقل
    // (٥٦ كيلوبايت ← ١٤ كيلوبايت).
    p_include_products: options.products !== false,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as RawFeed;
  const open: [string, boolean][] = Object.entries(raw.open_now ?? {})
    // القيمة `null` معناها «مش عارف» مش «مقفول» — بتتشال زي ما الدالة القديمة بتعمل.
    .filter(([, value]) => value === true || value === false)
    .map(([id, value]) => [id, value === true]);
  const feed: HomeFeed = {
    profile: raw.profile ?? null,
    zone: raw.zone ?? null,
    shops: raw.shops ?? [],
    products: raw.products ?? [],
    verified: raw.verified ?? [],
    open_now: new Map(open),
    my_shops: raw.my_shops ?? [],
    addresses: raw.addresses ?? [],
    live_order: raw.live_order ?? null,
  };
  // البوابة بتقرا البروفايل من النداء ده، والشاشة الرئيسية بتقرا الباقي من
  // نفس الرد. الكاش قصير (ثواني) وبمستخدم محدّد: لو حساب تاني دخل، ما ياخدش
  // بيانات حساب قبله.
  cache = { at: Date.now(), userId: feed.profile?.id ?? null, feed };
  // عدّاد النداءات الفعلي: كل نداء حقيقي بيتسجل في `boot_metrics`. الرقم ده
  // هو اللي بيورّي إذا الكاش وفّر فعلاً، من الاستخدام الحقيقي مش من سيناريو.
  void supabase
    .from('boot_metrics')
    .insert({ kind: 'home_feed_call', value: 1, note: options.products === false ? 'no-products' : 'full' })
    .then(() => undefined, () => undefined);
  return feed;
}

let cache: { at: number; userId: string | null; feed: HomeFeed } | null = null;

/**
 * عمر الكاش. كان ١٥ ثانية، وكل رجوع للرئيسية بعدها كان بينزّل الرد كامل
 * (٧٠ كيلو مع ٤٩ محل) — وده كان أكبر مصدر إيجرس في المشروع.
 *
 * ٩٠ ثانية: الرقم اللي بيقلّل النداءات ٦ مرات تقريبًا من غير ما الشاشة تبان
 * قديمة، لأن اللي بيتغيّر فعلًا (فتح/قفل محل، أوردر جديد) بيوصل بالريلتايم
 * وبيبطّل الكاش فورًا — مش مستني المدة تخلص.
 */
/** صفحة أصناف من `home_items`: ٢٠ صنف والإجمالي، بدل ٥٠ كيلو في النداء الواحد. */
export type HomeItemsPage = { total: number; items: Product[] };

export async function homeItems(
  options: { limit?: number; offset?: number; search?: string } = {},
): Promise<HomeItemsPage> {
  const { data, error } = await supabase.rpc('home_items', {
    p_limit: options.limit ?? 20,
    p_offset: options.offset ?? 0,
    p_search: (options.search ?? '').trim() || null,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as { total?: number | string; items?: Product[] };
  return { total: Number(raw.total ?? 0), items: (raw.items ?? []) as Product[] };
}

export const HOME_FEED_TTL_MS = 90000;

/** تغيير حقيقي في الداتا: الكاش بيتشال، واللي جاي بيقرا من جديد. */
export function invalidateHomeFeed(): void {
  cache = null;
}

/**
 * آخر رد من `home_feed` لو لسه طازة، لنفس المستخدم.
 *
 * الهدف: البوابة تطلب النداء مرة واحدة، والشاشة الرئيسية ترسم من نفس الرد
 * بدل رحلة تانية. لو الرد قديم أو لحساب تاني، بنرجّع null واللي بيطلب
 * بينادي من جديد — يعني ما فيش بيانات قديمة بتتعرض.
 */
export function cachedHomeFeed(userId: string | null, maxAgeMs = HOME_FEED_TTL_MS): HomeFeed | null {
  if (!cache) return null;
  if (Date.now() - cache.at > maxAgeMs) return null;
  if ((cache.userId ?? null) !== (userId ?? null)) return null;
  return cache.feed;
}
