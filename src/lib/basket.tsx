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

type StoredBasket = { lines: BasketLine[]; address: DeliveryAddress | null };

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

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as StoredBasket;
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
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const payload: StoredBasket = { lines, address };
    AsyncStorage.setItem(KEY, JSON.stringify(payload)).catch(() => undefined);
  }, [lines, address, ready]);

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
