import AsyncStorage from '@react-native-async-storage/async-storage';

import { basketFeed } from './courier';
import { activeZone, listProductsForShops, listZoneShops, myShops, shopDay } from './shops';

export type Nudge = {
  key: string;
  title: string;
  body: string;
  action: string;
  href: string;
};

/** «حاجة / حاجتين / حاجات»: العربي بيجمع من ٣ لـ ١٠، والمثنى ليه كلمة لوحده. */
function offersWord(n: number): string {
  if (n === 1) return 'حاجة';
  if (n === 2) return 'حاجتين';
  if (n >= 3 && n <= 10) return 'حاجات';
  return 'حاجة';
}

/** مفيش رسالة بين ١١ بالليل و٨ الصبح بتوقيت القاهرة. */
export function quietHoursNow(now: Date = new Date()): boolean {
  const hour = now.getHours();
  return hour >= 23 || hour < 8;
}

async function alreadyShownToday(key: string): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const seen = await AsyncStorage.getItem(`nudge:${key}:${day}`);
  return seen === '1';
}

export async function markNudgeShown(key: string): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  await AsyncStorage.setItem(`nudge:${key}:${day}`, '1');
}

/**
 * رسالة تشجيع واحدة بس، مبنية على حاجة حقيقية حصلت، ومفيش أكتر من واحدة في اليوم لكل شخص.
 * كل واحدة ليها زرار واحد ينفّذها.
 */
export async function pickNudge(role: 'customer' | 'shop' | 'courier'): Promise<Nudge | null> {
  try {
    if (quietHoursNow()) return null;

    if (role === 'shop') {
      const shops = await myShops();
      const shop = shops[0];
      if (!shop) return null;
      if (await alreadyShownToday(`shop:${shop.id}`)) return null;
      const day = await shopDay(shop.id).catch(() => null);
      if (!day || (day.orders_count ?? 0) > 0) return null;
      return {
        key: 'shop-quiet-day',
        title: 'النهاردة لسه مفيش أوردر',
        body: 'يوم هادي. حاجة صغيرة عليها عرض بتبان للناس في الرئيسية، وجربها بدل ما تفضل مستني.',
        action: 'اعمل عرض',
        href: '/catalogue',
      };
    }

    if (role === 'courier') {
      const feed = await basketFeed().catch(() => []);
      if (feed.length === 0) return null;
      if (await alreadyShownToday('courier')) return null;
      return {
        key: 'courier-waiting',
        title: `فيه ${feed.length} أوردر مستني في منطقتك`,
        body: 'انزل متاح وشوفهم. أول واحد بياخدهم.',
        action: 'افتح السلات',
        href: '/courier',
      };
    }

    const zone = await activeZone();
    if (!zone) return null;
    if (await alreadyShownToday('customer')) return null;
    const shops = await listZoneShops(zone.id);
    const products = await listProductsForShops(shops.map((shop) => shop.id));
    const offers = products.filter((product) => (product.compare_price_cents ?? 0) > product.price_cents);
    if (offers.length === 0) return null;
    const cheapest = offers.slice().sort((a, b) => a.price_cents - b.price_cents)[0];
    return {
      key: 'customer-offer',
      title: `فيه ${offers.length} ${offersWord(offers.length)} عليها عرض في منطقتك`,
      body: `أرخصها ${cheapest.name.trim()} بـ${Math.round(cheapest.price_cents / 100)} جنيه بدل ${Math.round((cheapest.compare_price_cents ?? 0) / 100)}.`,
      action: 'شوف العروض',
      href: '/offers',
    };
  } catch {
    return null;
  }
}
