import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { productPrepMinutes, type Product, type Shop } from './shops';
import { supabase } from './supabase';

export type BasketLine = {
  product_id: string;
  shop_id: string;
  shop_name: string;
  name: string;
  price_cents: number;
  image_url: string | null;
  quantity: number;
  /**
   * وقت تحضير السطر وقت ما اتحط في السلة: وقت الأكلة لو ليها وقت، وإلا وقت
   * المحل. الوعد في السلة بيتقري من السطور، مش من رقم المحل، لأن مطبخ بيتي
   * كل أكلة عنده ليها وقتها ورقم المحل مالوش معنى هناك.
   */
  prep_minutes?: number | null;
};

export type DeliveryAddress = { text: string; lat: number; lng: number };

/**
 * السلة والعنوان محفوظين على الجهاز، فلازم يكونوا مربوطين بحساب واحد بعينه.
 * من غير `owner` أي حد بيدخل بعد تسجيل الخروج بيشوف عنوان اللي قبله ويقدر
 * يطلب عليه — ده تسريب خصوصية، مش راحة.
 */
type StoredBasket = { lines: BasketLine[]; address: DeliveryAddress | null; owner?: string | null };

const OWNER_KEY = 'delivery.basket.owner';

/** بيمسح السلة والعنوان من الجهاز. بيتنادى عند تسجيل الخروج وإنشاء حساب. */
export async function clearStoredBasket() {
  await AsyncStorage.multiRemove([KEY, OWNER_KEY]).catch(() => undefined);
}

type BasketValue = {
  lines: BasketLine[];
  /** Shop ids in the order they were added — this is the route order. */
  shopOrder: string[];
  address: DeliveryAddress | null;
  ready: boolean;
  count: number;
  shopCount: number;
  subtotalCents: number;
  quantityOf: (productId: string) => number;
  addLine: (product: Product, shop: Shop) => void;
  setQuantity: (productId: string, quantity: number) => void;
  removeLine: (productId: string) => void;
  removeShop: (shopId: string) => void;
  setAddress: (address: DeliveryAddress | null) => void;
  clear: () => void;
};

const KEY = 'delivery.basket.v1';
const BasketContext = createContext<BasketValue | null>(null);

export function BasketProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<BasketLine[]>([]);
  const [address, setAddressState] = useState<DeliveryAddress | null>(null);
  const [ready, setReady] = useState(false);
  // صاحب السلة المحفوظة. السلة بتتحفظ بالحساب، مش بالمتصفح.
  const [ownerId, setOwnerId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const session = await supabase.auth.getSession().catch(() => null);
      const uid = session?.data?.session?.user?.id ?? null;
      if (!active) return;
      setOwnerId(uid);
      let raw: string | null = null;
      try {
        raw = await AsyncStorage.getItem(KEY);
      } catch {
        raw = null;
      }
      if (!active) return;
      if (!raw) {
        setReady(true);
        return;
      }
      try {
        const parsed = JSON.parse(raw) as StoredBasket;
        // سلة محفوظة لحساب تاني: تتشال، مش تظهر لحد تاني. ده عنوان حد تاني،
        // ومش من حقه يتعرض ولا يتطلب عليه.
        if (parsed.owner && uid && parsed.owner !== uid) {
          await clearStoredBasket();
          if (active) setReady(true);
          return;
        }
        // السلة محفوظة على الجهاز، وسلة قديمة ممكن يكون فيها كمية بكسر (5.5 من
        // نسخة كانت بتوزن). السيرفر بيرفضها بـ«invalid input syntax for type
        // integer» والعميل بيتقفل قبل الدفع. فبنصلّحها هنا مرة واحدة.
        if (Array.isArray(parsed.lines)) {
          setLines(
            parsed.lines.map((line) => ({
              ...line,
              quantity: Math.max(1, Math.min(99, Math.round(Number(line.quantity) || 1))),
            })),
          );
        }
        if (parsed.address && typeof parsed.address.lat === 'number') setAddressState(parsed.address);
      } catch {
        // سلة تالفة: بتتجاهل، والمستخدم بيبدأ من غيرها.
      }
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const payload: StoredBasket = { lines, address, owner: ownerId };
    AsyncStorage.setItem(KEY, JSON.stringify(payload)).catch(() => undefined);
    AsyncStorage.setItem(OWNER_KEY, ownerId ?? '').catch(() => undefined);
  }, [lines, address, ready, ownerId]);

  const addLine = useCallback((product: Product, shop: Shop) => {
    setLines((current) => {
      const existing = current.find((line) => line.product_id === product.id);
      if (existing) {
        return current.map((line) =>
          line.product_id === product.id ? { ...line, quantity: Math.min(99, line.quantity + 1) } : line,
        );
      }
      return [
        ...current,
        {
          product_id: product.id,
          shop_id: shop.id,
          shop_name: shop.name,
          name: product.name,
          price_cents: product.price_cents,
          image_url: product.image_url,
          prep_minutes: productPrepMinutes(product, shop),
          quantity: 1,
        },
      ];
    });
  }, []);

  const setQuantity = useCallback((productId: string, quantity: number) => {
    setLines((current) => {
      if (quantity <= 0) return current.filter((line) => line.product_id !== productId);
      return current.map((line) =>
        line.product_id === productId ? { ...line, quantity: Math.min(99, quantity) } : line,
      );
    });
  }, []);

  const removeLine = useCallback((productId: string) => {
    setLines((current) => current.filter((line) => line.product_id !== productId));
  }, []);

  const removeShop = useCallback((shopId: string) => {
    setLines((current) => current.filter((line) => line.shop_id !== shopId));
  }, []);

  const setAddress = useCallback((next: DeliveryAddress | null) => setAddressState(next), []);
  const clear = useCallback(() => {
    setLines([]);
    setAddressState(null);
  }, []);

  const shopOrder = useMemo(() => {
    const seen: string[] = [];
    for (const line of lines) if (!seen.includes(line.shop_id)) seen.push(line.shop_id);
    return seen;
  }, [lines]);

  const count = useMemo(() => lines.reduce((sum, line) => sum + line.quantity, 0), [lines]);
  const subtotalCents = useMemo(
    () => lines.reduce((sum, line) => sum + line.price_cents * line.quantity, 0),
    [lines],
  );
  const quantityOf = useCallback(
    (productId: string) => lines.find((line) => line.product_id === productId)?.quantity ?? 0,
    [lines],
  );

  const value: BasketValue = {
    lines,
    shopOrder,
    address,
    ready,
    count,
    shopCount: shopOrder.length,
    subtotalCents,
    quantityOf,
    addLine,
    setQuantity,
    removeLine,
    removeShop,
    setAddress,
    clear,
  };

  return <BasketContext.Provider value={value}>{children}</BasketContext.Provider>;
}

export function useBasket(): BasketValue {
  const value = useContext(BasketContext);
  if (!value) throw new Error('useBasket has to be used inside BasketProvider');
  return value;
}
