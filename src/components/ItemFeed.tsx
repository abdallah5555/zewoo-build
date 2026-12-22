import { color } from '../design/tokens';
import { useMemo, useState } from 'react';
import {
  Image,
  Pressable,
  View
} from 'react-native';

import { Badge, Btn, Card, Divider, Field, H2, P } from './ui';
import { useBasket } from '../lib/basket';
import { egp, latinDigits } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { SHOP_CATEGORIES } from '../lib/review';
import { productPrepMinutes, type Product, type Shop } from '../lib/shops';
import { Text } from './Text';
import { priceText } from '../lib/price';

/** Lower case and drop Arabic diacritics and the letter variants people mix up when typing. */
export function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim();
}

type Feed = { product: Product; shop: Shop };

/**
 * Every available item in the zone in one list. The category is the shop's
 * category, because that is the only place a category is recorded today.
 * Adding to the basket goes through the same basket as the shop page, so the
 * shop limit and the open-shop rule are the same.
 */
export function ItemFeed({
  shops,
  products,
  maxShops,
  serverSearch = false,
  onSearch,
  total,
}: {
  shops: Shop[];
  products: Product[];
  maxShops: number;
  /** البحث بقى على السيرفر: الشاشة بتبعت الكلمة، والفلتر المحلي بيتقفل. */
  serverSearch?: boolean;
  onSearch?: (query: string) => void;
  /** إجمالي النتائج على السيرفر — بيظهر لما يكون فيه بحث. */
  total?: number;
}) {
  const { t, text, row, ar, lang } = useI18n();
  const basket = useBasket();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);

  const shopById = useMemo(() => new Map(shops.map((shop) => [shop.id, shop])), [shops]);

  const items = useMemo(() => {
    const needle = normalizeSearch(query);
    const out: Feed[] = [];
    for (const product of products) {
      if (!product.is_available) continue;
      const shop = shopById.get(product.shop_id);
      if (!shop) continue;
      const shopCategory = shop.category ?? 'other';
      const known = SHOP_CATEGORIES.some((c) => c.id === shopCategory);
      const bucket = known ? shopCategory : 'other';
      if (category && bucket !== category) continue;
      if (!serverSearch && needle) {
        const hay = normalizeSearch(`${product.name} ${product.description ?? ''} ${shop.name}`);
        if (!hay.includes(needle)) continue;
      }
      out.push({ product, shop });
    }
    // Open shops first, then by name.
    out.sort(
      (a, b) =>
        Number(b.shop.is_open) - Number(a.shop.is_open) || a.product.name.localeCompare(b.product.name, lang),
    );
    return out;
  }, [products, shopById, query, category, lang]);

  const chips: { id: string | null; label: string }[] = [
    { id: null, label: t('allCategories') },
    ...SHOP_CATEGORIES.map((c) => ({ id: c.id as string, label: ar ? c.ar : c.en })),
  ];

  return (
    <View style={{ gap: 12 }}>
      <Field
        label={t('searchItems')}
        value={query}
        onChangeText={(next) => {
          setQuery(next);
          if (serverSearch) onSearch?.(next);
        }}
        placeholder={t('searchItems')}
      />
      <View style={[row, { gap: 8, flexWrap: 'wrap' }]}>
          {chips.map((chip) => {
            const active = chip.id === category;
            return (
              <Pressable
                key={chip.id ?? 'all'}
                onPress={() => setCategory(chip.id)}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 999,
                  backgroundColor: active ? color.ink : color.surfaceAlt,
                }}>
                <Text style={{ color: active ? color.white : color.ink, fontWeight: '600' }}>{chip.label}</Text>
              </Pressable>
            );
          })}
      </View>

      {serverSearch && query.trim() && items.length > 0 ? (
        <P muted style={text}>{`${total ?? items.length} نتيجة لـ«${query.trim()}»`}</P>
      ) : null}
      {items.length === 0 ? (
        <P muted style={text}>
          {serverSearch && query.trim()
            ? `مفيش نتايج لـ«${query.trim()}». جرّب كلمة تانية.`
            : t('noItemsFound')}
        </P>
      ) : (
        items.map(({ product, shop }) => {
          const quantity = basket.quantityOf(product.id);
          const inBasket = basket.shopOrder.includes(shop.id);
          const full = !inBasket && basket.shopCount >= maxShops;
          return (
            <Card key={product.id}>
              <View style={[row, { gap: 12 }]}>
                {product.image_url ? (
                  <Image source={{ uri: product.image_url }} style={{ width: 64, height: 64, borderRadius: 12 }} />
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
                    <P muted>—</P>
                  </View>
                )}
                <View style={{ flex: 1, gap: 4 }}>
                  <H2 style={text}>{latinDigits(product.name)}</H2>
                  <P muted style={text}>
                    {t('itemFromShop', { shop: shop.name })}
                  </P>
                  <P style={text}>{priceText(product)}</P>
                  {productPrepMinutes(product, shop) > 0 ? (
                    <P muted style={text}>
                      {t('prepMinutes', { n: productPrepMinutes(product, shop) })}
                    </P>
                  ) : null}
                </View>
                <Badge label={shop.is_open ? t('open') : t('closed')} tone={shop.is_open ? 'ok' : 'danger'} />
              </View>
              <Divider />
              {quantity === 0 ? (
                <Btn
                  label={full ? t('basketIsFull') : t('addToBasket')}
                  small
                  disabled={full || !shop.is_open}
                  onPress={() => basket.addLine(product, shop)}
                />
              ) : (
                <View style={[row, { alignItems: 'center', gap: 12 }]}>
                  <Btn label="−" kind="ghost" small onPress={() => basket.setQuantity(product.id, quantity - 1)} />
                  <Text style={{ fontSize: 18, fontWeight: '600', minWidth: 28, textAlign: 'center' }}>{quantity}</Text>
                  <Btn label="+" kind="ghost" small onPress={() => basket.setQuantity(product.id, quantity + 1)} />
                  <View style={{ flex: 1 }} />
                  <Badge label={egp(product.price_cents * quantity)} />
                </View>
              )}
            </Card>
          );
        })
      )}
    </View>
  );
}
