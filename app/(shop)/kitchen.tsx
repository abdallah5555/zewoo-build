import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, Divider, Field, H1, ListRow, Loading, Note, P, Screen, Toggle } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { BookingManager } from '../../src/components/BookingManager';
import { useI18n } from '../../src/lib/i18n';
import { egp } from '../../src/lib/format';
import { reported } from '../../src/lib/errorReport';
import { listProducts, myShops, type Product, type Shop } from '../../src/lib/shops';
import {
  cookDaysText,
  homeFoodRate,
  mealState,
  saveTodayRow,
  todayRows,
  type DayRow,
  type HomeFoodRate,
} from '../../src/lib/homeKitchen';

/**
 * شاشة الطبّاخة: النهاردة بتطبخ إيه، وكام واحدة، وفاضل كام.
 * العدد هنا هو عدد النهاردة بس — بكرة صف جديد بيبدأ من صفر لوحده، عشان ما
 * نبقاش بنصفّر عدّاد ونخسر رقم امبارح.
 */
export default function KitchenToday() {
  const router = useRouter();
  const { t, text } = useI18n();
  const [shop, setShop] = useState<Shop | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [rows, setRows] = useState<Record<string, DayRow>>({});
  const [qty, setQty] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rate, setRate] = useState<HomeFoodRate | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [shops, foodRate] = await Promise.all([myShops(), homeFoodRate()]);
      setRate(foodRate);
      const mine = shops[0] ?? null;
      setShop(mine);
      if (!mine) {
        setProducts([]);
        setRows({});
        return;
      }
      const list = await listProducts(mine.id);
      setProducts(list);
      const today = await todayRows(list.map((product) => product.id));
      setRows(today);
      setQty(
        Object.fromEntries(
          list.map((product) => {
            const row = today[product.id];
            return [product.id, row && row.qty_total > 0 ? String(row.qty_total) : ''];
          }),
        ),
      );
    } catch (caught) {
      setError(reported('kitchen load', caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function saveQty(product: Product) {
    const raw = (qty[product.id] ?? '').trim();
    const value = raw === '' ? 0 : Number(raw);
    if (!Number.isInteger(value) || value < 0 || value > 9999) {
      setError('اكتب عدد صحيح من ٠ لـ ٩٩٩٩.');
      return;
    }
    const sold = rows[product.id]?.qty_sold ?? 0;
    if (value < sold) {
      setError(`اتباع ${sold} من ${product.name} خلاص، فمينفعش العدد النهاردة يقل عن كده.`);
      return;
    }
    setBusy(product.id);
    setError(null);
    setNotice(null);
    try {
      await saveTodayRow(product.id, { qtyTotal: value });
      await load();
      setNotice(`${product.name}: ${t('kitchenSaved')}`);
    } catch (caught) {
      setError(reported('kitchen save today qty', caught));
    } finally {
      setBusy(null);
    }
  }

  async function toggleClosed(product: Product, closed: boolean) {
    setBusy(product.id);
    setError(null);
    setNotice(null);
    try {
      await saveTodayRow(product.id, { closed });
      await load();
    } catch (caught) {
      setError(reported('kitchen close item', caught));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading />;

  const homeKitchen = shop?.seller_kind === 'home_kitchen';
  const open = shop?.is_open ?? false;
  const cooking = products.filter((product) => mealState(product, rows[product.id], open).orderable).length;

  return (
    <Screen>
      <H1 style={text}>{t('kitchenTitle')}</H1>
      <P muted style={text}>{t('kitchenIntro')}</P>
      {error ? <Note tone="danger">{error}</Note> : null}
      {notice ? <Note tone="ok">{notice}</Note> : null}

      {!shop ? (
        <Card>
          <P style={text}>{t('kitchenNoShop')}</P>
          <Btn label={t('setupShop')} onPress={() => router.push('/setup' as never)} />
        </Card>
      ) : !homeKitchen ? (
        <Card>
          <P style={text}>{t('kitchenNotHome')}</P>
          <Btn label={t('backToMyShop')} kind="ghost" onPress={() => router.replace('/shop' as never)} />
        </Card>
      ) : (
        <>
          <Card>
            <P muted style={text}>
              {products.length === 0
                ? t('kitchenNoDishes')
                : `${cooking} من ${products.length} أكلات مفتوحة للطلب النهاردة`}
            </P>
            <Btn label={t('kitchenAddDish')} kind="ghost" small onPress={() => router.push('/catalogue' as never)} />
          </Card>

          {rate && rate.bps > 0 ? (
            <Card>
              <P muted style={text}>
                {`عمولة أكل البيتي ${rate.bps / 100}٪ من قيمة سلة الأكل — بتتخصم من نصيب المنصة في الطلب، مش بتتضاف على العميل.`}
              </P>
              {rate.wallet_open ? null : (
                <P muted style={text}>المحفظة لسه مقفولة، فالنسبة دي مش بتتحصّل دلوقتي.</P>
              )}
            </Card>
          ) : null}

          <BookingManager shopId={shop.id} />

          {products.map((product) => {
            const row = rows[product.id];
            const state = mealState(product, row, shop.is_open);
            return (
              <Card key={product.id}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[text, { fontSize: 17, fontWeight: '700' }]}>{product.name}</Text>
                    <P muted style={text}>
                      {egp(product.price_cents)} · {cookDaysText(product.cook_days)}
                    </P>
                  </View>
                  {state.line ? (
                    <Badge
                      label={state.line}
                      tone={state.tone === 'danger' ? 'danger' : state.tone === 'warn' ? 'warn' : 'ok'}
                    />
                  ) : null}
                </View>

                <Divider />

                <Field
                  label={t('kitchenQtyLabel')}
                  value={qty[product.id] ?? ''}
                  onChangeText={(next) => setQty((current) => ({ ...current, [product.id]: next }))}
                  placeholder="12"
                  keyboardType="number-pad"
                />
                <P muted style={text}>{t('kitchenQtyHint')}</P>
                {row && row.qty_sold > 0 ? (
                  <P muted style={text}>
                    اتباع النهاردة {row.qty_sold} · فاضل {Math.max(0, row.qty_total - row.qty_sold)}
                  </P>
                ) : null}
                <Btn label={t('saveChanges')} small busy={busy === product.id} onPress={() => saveQty(product)} />

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <P style={text}>{t('kitchenClosedToday')}</P>
                  <Toggle
                    value={Boolean(row?.closed)}
                    disabled={busy === product.id}
                    onChange={(next) => toggleClosed(product, next)}
                  />
                </View>
              </Card>
            );
          })}

          <Divider />
          <ListRow
            icon="orders"
            title={t('openOrderBoard')}
            subtitle={t('ordersTitle')}
            onPress={() => router.push('/orders' as never)}
          />
          <ListRow
            icon="money"
            title={t('shopDayTitle')}
            subtitle={t('shopDaySold')}
            onPress={() => router.push('/money' as never)}
          />
          <Btn label={t('backToMyShop')} kind="ghost" onPress={() => router.replace('/shop' as never)} />
        </>
      )}
    </Screen>
  );
}
