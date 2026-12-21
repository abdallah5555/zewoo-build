import { supabase } from './supabase';
import type { MyShopEntry, Product, Shop, Zone } from './shops';
import type { SavedAddress } from './addresses';

/** الأوردر الشغال: أقل حاجة الشاشة الرئيسية بتعرضها. */
export type LiveOrder = { id: string; code: string | null; status: string };

export type HomeFeed = {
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
  return {
    zone: raw.zone ?? null,
    shops: raw.shops ?? [],
    products: raw.products ?? [],
    verified: raw.verified ?? [],
    open_now: new Map(open),
    my_shops: raw.my_shops ?? [],
    addresses: raw.addresses ?? [],
    live_order: raw.live_order ?? null,
  };
}
