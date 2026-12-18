import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { AppBar, Badge, Btn, Empty, Loading, Note, P, Screen, Tap } from '../../src/components/ui';
import { HelpLink } from '../../src/components/HelpLink';
import { Icon } from '../../src/components/Icon';
import { dayTime, egp } from '../../src/lib/format';
import { RatingsAboutMe } from '../../src/components/RatingsAboutMe';
import { useI18n } from '../../src/lib/i18n';
import { readableDbError } from '../../src/lib/messages';
import { customerOrderWord, MY_ORDERS_PAGE, myOrders, type Order } from '../../src/lib/orders';
import { color, radius, shadow, space, type as T } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';

const LIVE = ['placed', 'confirmed', 'ready', 'assigned', 'picking_up', 'delivering'];

function tone(status: string): 'ok' | 'danger' | 'warn' | 'chip' {
  if (status === 'delivered') return 'ok';
  if (status === 'cancelled' || status === 'failed') return 'danger';
  if (LIVE.includes(status)) return 'warn';
  return 'chip';
}

export default function MyOrders() {
  const router = useRouter();
  const { t, text, row, ltr, status, count } = useI18n();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // آخر صفحة رجعت كاملة = فيه احتمال أكبر. العميل عنده ٥٤ أوردر كان بيشوف
  // ٣٠ وبس، والباقي مش موجود في أي مكان.
  const [hasMore, setHasMore] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const page = await myOrders(0);
      setOrders(page);
      setHasMore(page.length === MY_ORDERS_PAGE);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (moreBusy || !hasMore) return;
    setMoreBusy(true);
    try {
      const page = await myOrders(orders.length);
      setOrders((prev) => {
        const seen = new Set(prev.map((o) => o.id));
        return [...prev, ...page.filter((o) => !seen.has(o.id))];
      });
      setHasMore(page.length === MY_ORDERS_PAGE);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setMoreBusy(false);
    }
  }, [hasMore, moreBusy, orders.length]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const header = (
    <AppBar
      title={t('myOrders')}
      onBack={() => router.replace('/customer')}
      right={
        <Tap onPress={load} accessibilityLabel={t('refresh')}>
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 14,
              backgroundColor: color.surface,
              borderWidth: 1,
              borderColor: color.line,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <Icon name="refresh" size={18} color={color.ink} />
          </View>
        </Tap>
      }
    />
  );

  if (loading)
    return (
      <Screen scroll={false} header={header}>
        <Loading />
      </Screen>
    );

  return (
    <Screen header={header}>
      {error ? <Note tone="danger">{error}</Note> : null}

      {orders.length === 0 ? (
        <Empty
          icon="orders"
          title={t('noOrders')}
          action={<Btn label={t('tabShops')} onPress={() => router.replace('/customer')} />}
        />
      ) : null}

      {orders.map((order) => (
        <Tap key={order.id} onPress={() => router.push(`/order/${order.id}`)}>
          <View style={styles.card}>
            <View style={[row, { alignItems: 'center', justifyContent: 'space-between', gap: space.md }]}>
              <Text style={[styles.code, ltr]}>#{order.code}</Text>
              {/* اللستة دي بيقراها العميل وهو مستعجل: الجملة تقول الأكل فين،
                  مش اسم الحالة الداخلية في الداتابيز. */}
              <Badge label={customerOrderWord(order.status)} tone={tone(order.status)} />
            </View>
            <Text style={[styles.meta, text]}>
              {dayTime(order.placed_at)} · {count('shops', order.shops_count)} · {egp(order.total_cents)}
            </Text>
            <View style={[row, { alignItems: 'center', gap: 6 }]}>
              <Icon name="pin" size={14} color={color.faint} />
              <Text style={[styles.addr, text]} numberOfLines={1}>
                {order.delivery_address_text}
              </Text>
            </View>
          </View>
        </Tap>
      ))}

      {hasMore ? (
        <Btn label={moreBusy ? 'بيحمّل…' : 'حمّل أكتر'} kind="secondary" busy={moreBusy} onPress={loadMore} />
      ) : null}

      <HelpLink slug="customer-track" text="مش لاقي أوردر أو عايز تعرف هو فين؟" />
      <RatingsAboutMe role="customer" />
    </Screen>
  );
}

const styles = {
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.sm,
    ...shadow.card,
  } as const,
  code: { ...T.h3, color: color.ink, writingDirection: 'ltr' as const },
  meta: { ...T.small, color: color.muted },
  addr: { ...T.small, color: color.faint, flex: 1 },
};
