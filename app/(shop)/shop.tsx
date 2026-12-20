import { useCallback, useState } from 'react';
import { BiometricSetting } from '../../src/components/BiometricSetting';
import { displayAccount } from '../../src/lib/phone';
import { Image, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, Divider, H2, ListRow, Loading, Note, P, Row, Screen, SectionTitle } from '../../src/components/ui';
import { HelpLink } from '../../src/components/HelpLink';
import { WalletCard } from '../../src/components/WalletCard';
import { useAuth } from '../../src/lib/auth';
import { dayTime, egp, orderCode } from '../../src/lib/format';
import { DocumentList, HealthCertificateCard, ReviewStatus } from '../../src/components/Onboarding';
import { DeleteAccount } from '../../src/components/DeleteAccount';
import { RatingsAboutMe } from '../../src/components/RatingsAboutMe';
import { ShopVideo } from '../../src/components/ShopVideo';
import { useI18n } from '../../src/lib/i18n';
import { color, money, radius, shadow, space, type as T } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';
import { myReviewState, reviewCounts, type ReviewState } from '../../src/lib/review';
import { readableDbError } from '../../src/lib/messages';
import { shopOrderShops, type OrderShop } from '../../src/lib/orders';
import { myShops, shopDay, updateShop, type Shop, type ShopDay } from '../../src/lib/shops';
import { openShopToday, shopBackToHours, shopOpenState, type ShopOpenState } from '../../src/lib/shopHours';

export default function ShopHome() {
  const { session, signOut, profile } = useAuth();
  const router = useRouter();
  const { t, text, row: dirRow, ltr } = useI18n();
  const [shop, setShop] = useState<Shop | null>(null);
  const [orders, setOrders] = useState<OrderShop[]>([]);
  const [day, setDay] = useState<ShopDay | null>(null);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // الحالة الحقيقية اللي العميل شايفها: `is_open` لوحده مش كفاية، لأن المحل
  // بيفتح ويقفل بمواعيده. «مفتوح» على شاشة صاحب المحل و«مقفول دلوقتي» عند
  // العميل في نفس اللحظة = رقمين لنفس الحقيقة، وصاحب المحل مش عارف ليه.
  const [state, setState] = useState<ShopOpenState | null>(null);
  const [openingBusy, setOpeningBusy] = useState(false);
  // مطبخ بيتي: نفس الشاشة، ومعاها شاشة «مطبخي النهاردة».
  // الكوبي بيفضل كلام مطبخ من أول لحظة: الطبّاخة اللي لسه ما عملتش مطبخها
  // لسه معندهاش صف shop، فالدور هو اللي بيقول إنها مطبخ مش محل.
  const homeKitchen = shop?.seller_kind === 'home_kitchen' || profile?.role === 'cook';
  // «حاجات من البيت»: نفس شاشات البائع، بس الكلام بيقول «حاجات» مش «محل».
  const goods = shop?.seller_kind === 'home_goods' || profile?.role === 'home_goods';

  const load = useCallback(async () => {
    try {
      setError(null);
      // سقف لكل نداء: الطلب اللي ما بيرجعش ما يسيبش الشاشة على الهيكل للأبد.
      const cut = <T,>(work: Promise<T>) =>
        Promise.race([
          work,
          new Promise<T>((_, reject) => setTimeout(() => reject(new Error('SLOW_LOAD')), 12000)),
        ]);
      // المحل والمراجعة مستقلين، وبعدهم الأوردرات وحساب اليوم مستقلين كمان:
      // كانوا أربع رحلات ورا بعض، وكل رحلة على نت بطيء بتتضاعف.
      const [shops, reviewState] = await Promise.all([
        cut(myShops()),
        cut(myReviewState()).catch(() => null),
      ]);
      const mine = shops[0] ?? null;
      setShop(mine);
      setReview(reviewState);
      const [orderRows, dayValue, stateValue] = await Promise.all([
        mine ? cut(shopOrderShops([mine.id])) : Promise.resolve([]),
        mine ? cut(shopDay(mine.id)).catch(() => null) : Promise.resolve(null),
        // نفس الدالة اللي بيستخدمها العميل (`shop_open_now`) — مش حساب تاني هنا.
        mine ? cut(shopOpenState(mine.id)).catch(() => null) : Promise.resolve(null),
      ]);
      setOrders(orderRows);
      setDay(dayValue);
      setState(stateValue);
    } catch (caught) {
      const message = (caught as Error).message;
      setError(message === 'SLOW_LOAD' ? t('shopLoadSlow') : readableDbError(message));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      load();
      // الأوردر اللي بيتسلّم وانت واقف على الشاشة كان بيسيب العداد قديم،
      // فالواجهة كانت بتقول «١ شغال» واللوحة نفسها فاضية. بنعيد القراية
      // كل ٢٥ ثانية طول ما الشاشة في إيدك.
      const timer = setInterval(() => {
        load();
      }, 25000);
      return () => clearInterval(timer);
    }, [load]),
  );

  async function backToHours() {
    if (!shop || !approved) return;
    setOpeningBusy(true);
    try {
      await shopBackToHours(shop.id);
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setOpeningBusy(false);
    }
  }

  async function openToday() {
    if (!shop || !approved) return;
    setOpeningBusy(true);
    try {
      await openShopToday(shop.id);
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setOpeningBusy(false);
    }
  }

  async function toggleOpen() {
    if (!shop || !approved) return;
    setSaving(true);
    try {
      await updateShop(shop.id, { is_open: !shop.is_open });
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Loading label={t('loadingShop')} />;
  // Ops can approve a shop before the owner finishes the wizard. An approved
  // shop must reach its board, otherwise it looks locked out of its own account.
  //
  // والحساب اللي لسه ما كمّلش مابقاش بيتقفل على المعالج: بيتفرج على شاشته
  // ومعاه شريط «كمّل بياناتك». القفل كان بيخلي صاحب محل عنده حساب يدخل يلاقي
  // نفسه مطلوب منه نفس الخطوة تاني، ومفيش شاشة تقوله إيه الناقص. اللي بيوقف
  // الشغل فعلاً (فتح وقفل المحل) لسه محروس بـapproved تحت.
  const needsDetails = Boolean(review && !review.submitted && review.status !== 'approved');

  // Only an approved shop can be open. Until then the card shows the review
  // state instead of an open/closed badge and carries no open/close control.
  const approved = review?.status === 'approved';
  // The shop's own state says what is actually in the way, not that "it is under review".
  const counts = reviewCounts(review);
  // الحالة والنص من السيرفر (`shop_open_state`) — نفس الدالة اللي شاشة
  // المواعيد بتستخدمها. الشاشة دي ما بتحسبش «مفتوح» ولا بتقارن `is_open`؛
  // كانت بتقرا العمود لوحده، فالمواعيد كانت بتقول «مفتوح دلوقتي» في نفس
  // اللحظة اللي الصفحة دي بتقول فيها «مقفول».
  const openState = state;
  const todayLine = !openState
    ? 'حالة المحل مش معروفة دلوقتي — السيرفر ما ردّش.'
    : !openState.has_hours
      ? (openState.is_open ?? shop?.is_open
          ? 'مفيش مواعيد محددة — مفتوح على طول لحد ما تقفله من الزرار تحت.'
          : 'مقفول دلوقتي — تقدر تفتحه بإيدك من الزرار تحت.')
      : openState.today_is_closed
        ? 'مواعيد النهاردة: مقفول النهاردة'
        : openState.opens_at && openState.closes_at
          ? `مواعيد النهاردة: من ${openState.opens_at} لـ ${openState.closes_at}`
          : 'مواعيد النهاردة مش محددة';

  const stateLabel = !approved
    ? counts.rejected > 0
      ? t('shopClosedRejected', { n: counts.rejected })
      : counts.missing > 0
        ? t('shopClosedMissing', { n: counts.missing })
        : t('shopClosedWaiting')
    : !openState
      ? 'مش عارفين لو مفتوح دلوقتي — السيرفر ما ردّش'
      : openState.state === 'open'
        ? 'مفتوح دلوقتي'
        : openState.state === 'closed_manual'
          ? 'مقفول بإيدك'
          : openState.state === 'closed_today'
            ? 'مقفول النهاردة — مواعيدك مقفولة النهاردة'
            : openState.state === 'closed_before_hours'
              ? `مقفول دلوقتي — مواعيدك بتبدأ ${openState.opens_at ?? ''}`.trim()
              : openState.state === 'closed_after_hours'
                ? `مقفول دلوقتي — مواعيد النهاردة خلصت ${openState.closes_at ?? ''}`.trim()
                : 'مقفول دلوقتي — بره مواعيد الشغل';

  const stateTone: 'ok' | 'danger' | 'warn' | 'muted' = !approved
    ? 'warn'
    : !openState
      ? 'muted'
      : openState.state === 'open'
        ? 'ok'
        : openState.state === 'closed_manual'
          ? 'danger'
          : 'warn';

  const waiting = orders.filter((row) => row.status === 'pending').length;
  const live = orders.filter((row) => ['accepted', 'preparing', 'ready'].includes(row.status)).length;

  return (
    <Screen
      header={
        <View style={styles.top}>
          {shop?.logo_url ? (
            <Image source={{ uri: shop.logo_url }} style={styles.logo} />
          ) : (
            <View style={[styles.logo, styles.logoEmpty]}>
              <Text style={styles.logoLetter}>{(shop?.name ?? 'م').slice(0, 1)}</Text>
            </View>
          )}
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[styles.shopName, text]} numberOfLines={1}>
              {shop?.name ?? (homeKitchen ? 'لسه مفيش صفحة للمطبخ' : goods ? 'لسه مفيش صفحة للحاجات' : t('noShopYet'))}
            </Text>
            <Badge label={stateLabel} tone={stateTone} />
            {/* مواعيد النهاردة ظاهرة على طول: صاحب المحل ما كانش شايفها هنا
                خالص، وكان بيدور عليها في شاشة تانية. */}
            {approved ? <P muted style={[text, { fontSize: 12.5 }]}>{todayLine}</P> : null}
          </View>
        </View>
      }>
      {/* زرار ببرواز، مش نص أحمر سايح: «ghost» كان بيطلع سطر أحمر من غير
          أي شكل، فكان بيقرا كأنه رسالة خطأ مش زرار. */}
      <Btn
        kind="secondary"
        small
        icon="bell"
        label={t('shopKeepAliveTitle')}
        onPress={() => router.push('/shop-keep-alive' as never)}
      />
      {needsDetails ? (
        // سطر واحد، مش كارت بياخد الشاشة. صاحب محل عنده صفحة بالفعل بيشوف
        // محله الأول؛ اللي ناقصه بياناته بيلاقيه سطر تحت اسمه، يدوس عليه أو
        // يسيبها. الكارت الكبير كان بيخلي الشاشة تقرا كأنها رجّعته للمعالج.
        <ListRow
          icon="alert"
          tone="warn"
          title="ناقصك خطوات في التسجيل"
          subtitle="بيانات المحل أو الورق أو تأكيد الرقم · المحل ما يفتحش للعملاء قبل ما تخلصها"
          onPress={() => router.push('/start' as never)}
        />
      ) : null}
      {error ? (
        <Card>
          <Note tone="danger">{error}</Note>
          <Btn
            kind="ghost"
            small
            label={t('retry')}
            onPress={() => {
              setLoading(true);
              load();
            }}
          />
        </Card>
      ) : null}

      {!shop ? (
        <Card>
          <H2 style={text}>{homeKitchen ? 'لسه مفيش صفحة للمطبخ' : goods ? 'لسه مفيش صفحة للحاجات' : t('noShopYet')}</H2>
          <P muted style={text}>
            {homeKitchen
              ? 'ضيف اسمك وتليفونك وعنوانك وموقعك. العملاء في المنطقة هيشوفوا المطبخ لما يفتح.'
              : t('noShopBody')}
          </P>
          <Btn label={homeKitchen ? 'جهّز المطبخ' : goods ? 'جهّز صفحتك' : t('setupShop')} onPress={() => router.push('/setup')} />
        </Card>
      ) : (
        <>
          {approved ? (
            <View style={[styles.stats, dirRow]}>
              {/* «مستني منك» هو الرقم الوحيد اللي بيطلب من صاحب المحل يتحرّك،
                  فبياخد أكبر رقم ولون تنبيه أول ما يبقى فيه شغل — مش نفس وزن
                  «بعت انهاردة» اللي رقم بيعدّي. */}
              <View style={[styles.statBox, waiting > 0 && styles.statBoxAlert]}>
                <Text style={[styles.statValue, styles.statValueBig, waiting > 0 && { color: money.owed }]}>
                  {waiting}
                </Text>
                <Text style={[styles.statLabel, text, waiting > 0 && { color: money.owed, fontWeight: '800' }]}>
                  {t('waitingForYou')}
                </Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statValue}>{live}</Text>
                <Text style={[styles.statLabel, text]}>{t('inProgress')}</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statValue, { color: money.neutral }]}>{day ? egp(day.sold_cents) : '—'}</Text>
                <Text style={[styles.statLabel, text]}>{t('shopDaySold')}</Text>
              </View>
            </View>
          ) : null}
          {approved ? <HelpLink slug="shop-home-counters" text="الأرقام دي معناها إيه؟" /> : null}

          {approved ? (
            <Btn
              full
              kind={shop.is_open ? 'secondary' : 'primary'}
              label={homeKitchen ? (shop.is_open ? 'اقفل المطبخ' : 'افتح المطبخ') : goods ? (shop.is_open ? 'اقفل الحاجات' : 'افتح الحاجات') : shop.is_open ? t('closeShop') : t('openShop')}
              busy={saving}
              onPress={toggleOpen}
            />
          ) : null}
          {/* «افتح النهاردة»: المفتاح اليدوي مش بيفتح محلًا مقفول بمواعيده. */}
          {approved && state && !state.is_open && state.state !== 'closed_manual' ? (
            <Btn full kind="ok" label="افتح النهاردة" busy={openingBusy} onPress={openToday} />
          ) : null}
          {approved && state?.override_today ? (
            <Btn full kind="ghost" label="رجّع لمواعيدك" busy={openingBusy} onPress={backToHours} />
          ) : null}

          {approved ? (
            <View style={{ gap: space.sm }}>
              <ListRow
                icon="orders"
                title={t('openOrderBoard')}
                subtitle={t('ordersTitle')}
                right={
                  waiting > 0 ? (
                    <View style={styles.countPill}>
                      <Text style={styles.countText}>{waiting}</Text>
                    </View>
                  ) : undefined
                }
                onPress={() => router.push('/orders')}
              />
              {homeKitchen ? (
                <ListRow
                  icon="home"
                  title={t('kitchenTitle')}
                  subtitle={t('kitchenIntro')}
                  onPress={() => router.push('/kitchen' as never)}
                />
              ) : null}
              <ListRow
                icon="grid"
                title={goods ? 'الحاجات' : t('catalogue')}
                subtitle={goods ? 'الحاجات والأسعار والصور. اللي متاح بس هو اللي يتطلب.' : t('catalogueBody')}
                onPress={() => router.push('/catalogue')}
              />
              <ListRow icon="store" title={homeKitchen ? 'عدّل صفحة المطبخ' : goods ? 'عدّل صفحة الحاجات' : t('editShop')} onPress={() => router.push('/setup')} />
            </View>
          ) : null}

          {approved ? <WalletCard /> : null}
          {day && approved ? (
            <Card>
              <H2 style={text}>{t('shopDayTitle')}</H2>
              {/* الشاشة كانت بتقول تلات حاجات مختلفة عن نفس اليوم: «1 أوردر»،
                  وصافي 135 مقسوم 90/45، وتحتهم لستة فيها 8 أوردرات. تلات مجموعات
                  مختلفة، وكل واحدة كانت مكتوب عليها حاجة تانية. بنحسب كل رقم من
                  نفس اللستة اللي تحت، فالشاشة متتناقضش مع نفسها. */}
              {(() => {
                const rows: any[] = day.orders ?? [];
                const paidRow = (o: any) =>
                  ['cash_paid_to_shop', 'cash_collected'].includes(String(o.payment_status ?? '')) ||
                  (String(o.order_status ?? '') === 'delivered' &&
                    !['rejected', 'dropped'].includes(String(o.stop_status ?? '')));
                const deadRow = (o: any) =>
                  !paidRow(o) &&
                  (['rejected', 'dropped'].includes(String(o.stop_status ?? '')) ||
                    ['cancelled', 'failed'].includes(String(o.order_status ?? '')));
                const paid = rows.filter(paidRow);
                const dead = rows.filter(deadRow);
                // «مستنيين موافقتك» معناها حاجة واحدة: الأوردر لسه placed والمحل
                // ما قبلّهوش. قبل كده كان أي أوردر ما ادفعش وما اتلغاش بيتحسب
                // هنا، فالأوردرات اللي المحل قبلها وبعدها وقعت كانت بتظهر كأن
                // المحل لسه بيستنى يوافق عليها. الرقم كان غلط والكلام كان غلط.
                const stillOpen = rows.filter((o) => !paidRow(o) && !deadRow(o));
                const waiting = stillOpen.filter((o) => String(o.order_status ?? '') === 'placed');
                const acceptedStuck = stillOpen.filter((o) => String(o.order_status ?? '') !== 'placed');
                const coveredList = paid.filter((o) =>
                  ['cancelled', 'failed'].includes(String(o.order_status ?? '')),
                );
                const coveredCents = coveredList.reduce((n, o) => n + (o.subtotal_cents ?? 0), 0);
                const deliveredCents = Math.max(0, (day.earned_cents ?? 0) - coveredCents);
                return (
                  <>
                    <Row label="أوردرات اتقفلت وفلوسها دخلت" value={`${paid.length} أوردر`} />
                    {coveredList.length > 0 ? (
                      <>
                        <Row label="منها اتلغت بعد ما المندوب دفع للمحل" value={egp(coveredCents)} />
                        <Row label="ومنها وصلت للعميل" value={egp(deliveredCents)} />
                      </>
                    ) : null}
                    {waiting.length > 0 ? (
                      <Row label="لسه مستنيين موافقتك (مش فلوس)" value={`${waiting.length} أوردر`} />
                    ) : null}
                    {acceptedStuck.length > 0 ? (
                      <Row label="قبلتوها ولسه ما اتحركتش" value={`${acceptedStuck.length} أوردر`} />
                    ) : null}
                    {dead.length > 0 ? (
                      <Row label="اتلغت قبل أي فلوس" value={`${dead.length} أوردر`} />
                    ) : null}
                    <Row label={t('shopDayNet')} value={egp(day.net_cents)} strong />
                  </>
                );
              })()}
              {day.refund_owed_cents > 0 ? (
                <Note tone="danger">{t('refundOwed', { amount: egp(day.refund_owed_cents) })}</Note>
              ) : null}
              <Divider />
              <P muted style={text}>{(day.orders ?? []).length > 8
                ? `آخر 8 من ${(day.orders ?? []).length} أوردر النهاردة`
                : `${t('shopDayLogTitle')} · ${(day.orders ?? []).length}`}</P>
              {day.orders.length === 0 ? <P muted style={text}>{t('shopDayNoOrders')}</P> : null}
              {day.orders.slice(0, 8).map((row) => {
                const anyRow: any = row;
                const moneyIn =
                  ['cash_paid_to_shop', 'cash_collected'].includes(String(anyRow.payment_status ?? '')) ||
                  String(anyRow.order_status ?? '') === 'delivered';
                const wasCancelled = ['cancelled', 'failed'].includes(String(anyRow.order_status ?? ''));
                const word = moneyIn
                  ? wasCancelled
                    ? 'اتلغى بعد ما اتدفع'
                    : 'وصل'
                  : ['rejected', 'dropped'].includes(String(anyRow.stop_status ?? '')) || wasCancelled
                    ? 'اتلغى'
                    : 'مستني';
                return (
                  <Row
                    key={row.code}
                    label={`${orderCode(row.code)} · ${word} · ${dayTime(row.at)}`}
                    value={egp(row.subtotal_cents)}
                  />
                );
              })}
            </Card>
          ) : null}

          <ShopVideo goods={goods} />
          <ReviewStatus state={review} role="shop" />

          <HealthCertificateCard health={review?.health} />

          {/* مطبخ البيت لازم تلاقي مكان ترفع منه الشهادة قبل ما المهلة تخلص،
              مش بعد ما الأوردرات تتوقف. */}
          {review && (!review.can_work || review.health?.required || (review.missing_documents ?? []).length > 0 || (review.items ?? []).some((item) => item.status === 'rejected')) ? (
            <DocumentList role="shop" homeKitchen={homeKitchen} state={review} onChanged={load} />
          ) : null}
        </>
      )}

      <RatingsAboutMe role="shop" shopId={shop?.id ?? null} />

      <SectionTitle>{t('moreActions')}</SectionTitle>
      <View style={{ gap: space.sm }}>
        <ListRow icon="info" title={t('helpCenter')} onPress={() => router.push('/help' as never)} />
      </View>

      <SectionTitle>{t('account')}</SectionTitle>
      <Card>
        <BiometricSetting />
        <DeleteAccount />
      </Card>
      <Btn label={t('signOut')} kind="secondary" onPress={() => signOut()} />
      <Text style={[styles.account, ltr]}>{displayAccount(session?.user.email)}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
  logo: { width: 52, height: 52, borderRadius: 16 },
  logoEmpty: { backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' },
  logoLetter: { ...T.h2, color: color.primaryDark },
  shopName: { ...T.h2, color: color.ink },
  stats: { gap: space.sm },
  statBox: {
    flex: 1,
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.md,
    gap: 2,
    alignItems: 'center',
    ...shadow.card,
  },
  statValue: { ...T.number, color: color.ink },
  statValueBig: { fontSize: 26, lineHeight: 32 },
  statBoxAlert: { borderWidth: 1, borderColor: money.owed, backgroundColor: color.warnSoft },
  statLabel: { ...T.small, color: color.muted, textAlign: 'center' },
  countPill: { minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 8, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  countText: { color: color.white, fontSize: 13, fontWeight: '800' },
  account: { ...T.small, color: color.faint, textAlign: 'center' },
});
