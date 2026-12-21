import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Btn, Card, Field, H1, H2, Loading, Note, P, Row, Screen } from '../../src/components/ui';
import { RoleTabs } from '../../src/components/RoleTabs';
import { useI18n } from '../../src/lib/i18n';
import { centsToInput, egp, egpToCents, priceProblem } from '../../src/lib/format';
import {
  counterSale,
  myShopPermissions,
  listProducts,
  myShops,
  saveShopCost,
  shopCosts,
  shopStockDay,
  type Product,
  type Shop,
  type ShopStockDay,
} from '../../src/lib/shops';
import { readableDbError } from '../../src/lib/messages';
import { color, space } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';

/** عدّ الأصناف بالعربي الصح: صنف واحد، صنفين، أصناف. */
function lowLabel(count: number): string {
  if (count === 1) return 'صنف واحد قرب يخلص';
  if (count === 2) return 'صنفين قربوا يخلصوا';
  if (count <= 10) return `${count} أصناف قربت تخلص`;
  return `${count} صنف قرب يخلص`;
}

/** المخزن: العدد اللي فاضي، تكلفة كل صنف، وبيعة الكاشير. التكلفة والمكسب لصاحب المحل بس. */
export default function ShopInventory() {
  const { text } = useI18n();
  const router = useRouter();
  const [shop, setShop] = useState<Shop | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [day, setDay] = useState<ShopStockDay | null>(null);
  const [owner, setOwner] = useState(false);
  const [canSell, setCanSell] = useState(true);
  const [costs, setCosts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (mine: Shop, isOwner: boolean) => {
    const [rows, stockDay, costRows] = await Promise.all([
      listProducts(mine.id),
      shopStockDay(mine.id),
      isOwner ? shopCosts() : Promise.resolve([]),
    ]);
    setProducts(rows);
    setDay(stockDay);
    setCosts(Object.fromEntries(costRows.map((row) => [row.product_id, centsToInput(row.cost_cents)])));
  }, []);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        try {
          const shops = await myShops();
          const mine = shops[0] ?? null;
          setShop(mine);
          if (mine) {
            const perms = await myShopPermissions(mine.id);
            const seesCost = Boolean(perms?.cost_profit);
            setOwner(seesCost);
            setCanSell(perms ? Boolean(perms.counter_sales) : true);
            await load(mine, seesCost);
          }
        } finally {
          setLoading(false);
        }
      })();
    }, [load]),
  );

  async function quickSale(product: Product) {
    if (!shop) return;
    setBusy(product.id);
    setError(null);
    setNote(null);
    try {
      await counterSale(product.id, 1);
      await load(shop, owner);
      setNote(`اتباع ${product.name} بيع في المحل (مش أوردر من التطبيق)، والعدد نقص واحد.`);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  async function saveCost(product: Product) {
    if (!shop) return;
    const costText = costs[product.id] ?? '';
    const costIssue = priceProblem(costText);
    if (costIssue === 'empty' || costIssue === 'notNumber') {
      setError('اكتب تكلفة الصنف بالجنيه الأول.');
      setNote(null);
      return;
    }
    if (costIssue === 'tooLarge') {
      setError('التكلفة أكبر من 100,000 جنيه. راجع الرقم.');
      setNote(null);
      return;
    }
    const cents = egpToCents(costText);
    setSaving(product.id);
    setError(null);
    setNote(null);
    try {
      await saveShopCost(product.id, cents);
      await load(shop, owner);
      setNote(`اتحفظت تكلفة ${product.name}: ${egp(cents)}.`);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setSaving(null);
    }
  }

  if (loading) return <Loading />;

  const split =
    day && day.app_qty != null && day.counter_qty != null
      ? {
          appQty: day.app_qty,
          counterQty: day.counter_qty,
          appRevenue: day.app_revenue_cents ?? 0,
          counterRevenue: day.counter_revenue_cents ?? 0,
        }
      : null;
  const tracked = products.filter((product) => product.stock_qty != null);
  const low = tracked.filter((product) => (product.stock_qty ?? 0) <= (product.low_stock_threshold ?? 0));

  return (
    <Screen footer={<RoleTabs role="shop" active="stock" />}>
      <H1 style={text}>المخزن</H1>
      <P muted style={text}>
        {shop ? shop.name : 'المخزن'} · العدد اللي فاضي، والتكلفة، وبيعة الكاشير.
        {owner ? ' التكلفة والمكسب بيظهروا لك إنت بس.' : ''}
      </P>

      {day ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Card style={{ flex: 1 }}>
            <P muted style={[text, { fontSize: 12 }]}>من التطبيق</P>
            <P style={[text, { fontSize: 18, fontWeight: '800' }]}>{String(split ? split.appQty : day.sold_count)}</P>
            <P muted style={[text, { fontSize: 11 }]}>{split ? egp(split.appRevenue) : 'العدد المجموع'}</P>
          </Card>
          <Card style={{ flex: 1 }}>
            <P muted style={[text, { fontSize: 12 }]}>بيع في المحل</P>
            <P style={[text, { fontSize: 18, fontWeight: '800' }]}>{String(split ? split.counterQty : 0)}</P>
            <P muted style={[text, { fontSize: 11 }]}>{split ? egp(split.counterRevenue) : 'من زر بعت في المحل'}</P>
          </Card>
          {owner ? (
            <Card style={{ flex: 1 }}>
              <P muted style={[text, { fontSize: 12 }]}>مكسب النهاردة</P>
              <P style={[text, { fontSize: 18, fontWeight: '800', color: color.success }]}>{egp(day.profit_cents)}</P>
              <P muted style={[text, { fontSize: 11 }]}>{'الاتنين مع بعض'}</P>
            </Card>
          ) : null}
        </View>
      ) : null}

      {day && !split ? (
        <Note>
          الرقم فوق دلوقتي مجموع الاتنين مع بعض (أوردرات التطبيق + بيع المحل)، لأن السيرفر لسه بيرجّع الإجمالي بس.
          أول ما التفصيل ينزل، كل خانة هتوريك نصيبها لوحدها.
        </Note>
      ) : null}

      {owner && day && split ? (
        <Card>
          <Row label="إيراد من التطبيق" value={egp(split.appRevenue)} />
          <Row label="إيراد بيع في المحل" value={egp(split.counterRevenue)} />
          <Row label="الإجمالي" value={egp(day.revenue_cents)} strong />
        </Card>
      ) : null}

      {owner && day ? (
        <Card>
          <Row label="قيمة اللي في المخزن" value={egp(day.stock_value_cents)} strong />
          <Row label="تكلفة اللي اتباع النهاردة" value={egp(day.cost_cents)} />
        </Card>
      ) : null}

      {note ? <Note tone="ok">{note}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
      {low.length > 0 ? (
        <Note tone="warn">{`${lowLabel(low.length)}: ${low.map((product) => product.name).join(' · ')}`}</Note>
      ) : null}

      {products.length === 0 ? <Note>لسه مفيش أصناف. ضيفهم من المنتجات.</Note> : null}

      <Card>
        <H2 style={text}>الأصناف</H2>
        {products.map((product) => {
          const stock = product.stock_qty;
          const isLow = stock != null && stock <= (product.low_stock_threshold ?? 0);
          return (
            <View
              key={product.id}
              style={{ borderBottomWidth: 1, borderBottomColor: color.line, paddingVertical: space.sm, gap: 6 }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[text, { fontWeight: '700', flex: 1 }]}>{product.name}</Text>
                <Text style={[text, { fontWeight: '800', color: isLow ? color.warn : color.ink }]}>
                  {stock == null ? 'مش بيتابع' : `${stock} في المخزن`}
                </Text>
              </View>
              <Text style={[text, { color: color.muted, fontSize: 12 }]}>
                {`بيتباع ${egp(product.price_cents)} · حد التنبيه ${product.low_stock_threshold ?? 0}`}
              </Text>
              {owner ? (
                <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}>
                    <Field
                      label="تكلفة الصنف بالجنيه"
                      value={costs[product.id] ?? ''}
                      onChangeText={(value) => setCosts((current) => ({ ...current, [product.id]: value }))}
                      keyboardType="decimal-pad"
                      placeholder="0"
                      style={text}
                    />
                  </View>
                  <Btn
                    label="احفظ"
                    small
                    kind="ghost"
                    busy={saving === product.id}
                    onPress={() => saveCost(product)}
                  />
                </View>
              ) : null}
              {canSell ? (
                <Btn
                  label="بعت في المحل"
                  small
                  kind="ghost"
                  busy={busy === product.id}
                  onPress={() => quickSale(product)}
                />
              ) : null}
            </View>
          );
        })}
      </Card>

      <P muted style={[text, { fontSize: 12 }]}>
        الصنف اللي مش بيتابع عدد، البيعة بتتسجل من غير ما ينقص حاجة. الأوردرات بتنقص العدد لوحدها، ولو اتلغى
        الأوردر العدد يرجع.
      </P>
      <Btn label="روح للمنتجات" kind="ghost" onPress={() => router.replace('/catalogue' as never)} />
    </Screen>
  );
}
