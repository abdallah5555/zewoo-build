import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { AppBar, Badge, Btn, Card, Divider, Field, H2, Loading, Note, P, Screen } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { color } from '../../src/design/tokens';
import { useI18n } from '../../src/lib/i18n';
import { readableDbError } from '../../src/lib/messages';
import { myShopPrivate } from '../../src/lib/shops';
import {
  WEEK_ORDER,
  clearShopHours,
  hoursProblem,
  myShopHours,
  openShopToday,
  saveShopHours,
  shopBackToHours,
  shopOpenState,
  shortTime,
  type DayHours,
  type ShopOpenState,
} from '../../src/lib/shopHours';

/** الأيام السبعة بقيمة ابتدائية معقولة قبل ما المحل يكتب مواعيده. */
function blankWeek(): DayHours[] {
  return WEEK_ORDER.map((day) => ({ weekday: day.weekday, is_closed: false, opens_at: '10:00', closes_at: '23:00' }));
}

export default function ShopHoursScreen() {
  const router = useRouter();
  const { text } = useI18n();
  const [shopId, setShopId] = useState<string | null>(null);
  const [days, setDays] = useState<DayHours[]>(blankWeek);
  const [hasHours, setHasHours] = useState(false);
  const [openState, setOpenState] = useState<ShopOpenState | null>(null);
  // الحالة بتيجي من السيرفر كاملة؛ الشاشة ما بتحسبش «مفتوح» بنفسها.
  const openNow = openState ? openState.is_open : null;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const mine = await myShopPrivate();
      const id = mine[0]?.shop_id ?? null;
      setShopId(id);
      if (!id) {
        setLoading(false);
        return;
      }
      const rows = await myShopHours(id);
      setHasHours(rows.length > 0);
      if (rows.length > 0) {
        const week = blankWeek();
        for (const row of rows) {
          const index = week.findIndex((day) => day.weekday === row.weekday);
          if (index >= 0) week[index] = { ...week[index], ...row };
        }
        setDays(week);
      }
      setOpenState(await shopOpenState(id).catch(() => null));
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const patch = (weekday: number, next: Partial<DayHours>) => {
    setDays((current) => current.map((day) => (day.weekday === weekday ? { ...day, ...next } : day)));
    setNotice(null);
  };

  const save = async () => {
    if (!shopId) return;
    for (const day of days) {
      const problem = hoursProblem(day);
      const name = WEEK_ORDER.find((entry) => entry.weekday === day.weekday);
      if (problem === 'time') {
        setError(`وقت ${name?.ar ?? ''} مش مظبوط. اكتب الساعة بالشكل ده: 10:00.`);
        return;
      }
      if (problem === 'same') {
        setError(`وقت الفتح والقفل في ${name?.ar ?? ''} زي بعض — يعني المحل مقفول اليوم كله. لو ده قصدك، دوس «مقفول».`);
        return;
      }
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await saveShopHours(shopId, days);
      setHasHours(true);
      setOpenState(await shopOpenState(shopId).catch(() => null));
      setNotice('المواعيد اتحفظت. بره المواعيد دي المحل ما بيستقبلش طلبات جديدة، والأوردرات اللي اتقبلت بتكمل عادي.');
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!shopId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await clearShopHours(shopId);
      setDays(blankWeek());
      setHasHours(false);
      setOpenState(await shopOpenState(shopId).catch(() => null));
      setNotice('المواعيد اتشالت. المحل رجع مفتوح دايماً لحد ما تحدد مواعيد تانية.');
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const openToday = async () => {
    if (!shopId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await openShopToday(shopId);
      setOpenState(await shopOpenState(shopId).catch(() => null));
      setNotice('المحل فتح النهاردة. المواعيد بترجع تتحكم فيه من بكرة.');
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  };

  // «رجّع لمواعيدك»: من غيرها كان «افتح النهاردة» طريق باتجاه واحد — المحل
  // يفضل مفتوح لباقي اليوم ومفيش زرار يرجّعه لمواعيده.
  const backToHours = async () => {
    if (!shopId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await shopBackToHours(shopId);
      setOpenState(await shopOpenState(shopId).catch(() => null));
      setNotice('المحل رجع يتبع مواعيده.');
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading />;

  // حساب من غير محل: الشاشة مش «مش عارفين» — هي أصلًا مش ليه.
  if (!shopId) {
    return (
      <Screen header={<AppBar title="مواعيد الشغل" onBack={() => router.back()} />}>
        <Card>
          <H2 style={text}>مفيش محل على الحساب ده</H2>
          <P muted style={text}>
            الشاشة دي لصاحب المحل أو اللي بيشتغل فيه. الحساب اللي داخل دلوقتي مش مربوط بمحل، فمفيش مواعيد تتحفظ.
          </P>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen header={<AppBar title="مواعيد الشغل" onBack={() => router.back()} />}>
      <Card>
        <H2 style={text}>المحل دلوقتي</H2>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 6 }}>
          {openNow == null ? (
            <Text style={[text, { color: color.muted, fontWeight: '700' }]}>مش عارفين — السيرفر ما ردّش.</Text>
          ) : (
            <Badge label={openNow ? 'مفتوح دلوقتي' : 'مقفول دلوقتي'} tone={openNow ? 'ok' : 'danger'} />
          )}
          {openNow === false ? (
            <Btn label="افتح النهاردة" kind="ok" small busy={busy} onPress={() => void openToday()} />
          ) : null}
          {openState?.override_today ? (
            <Btn label="رجّع لمواعيدك" kind="ghost" small busy={busy} onPress={() => void backToHours()} />
          ) : null}
        </View>
        <P muted style={text}>
          {hasHours
            ? 'الرقم ده محسوب بالسيرفر بنفس القاعدة اللي بتوقف الطلبات الجديدة — مش بحساب في الشاشة.'
            : 'مفيش مواعيد محفوظة، والمحل مفتوح دايماً. حدد مواعيد تحت لو عايزه يفتح ويقفل لوحده.'}
        </P>
      </Card>

      {error ? <Note tone="danger">{error}</Note> : null}
      {notice ? <Note tone="ok">{notice}</Note> : null}

      <Card>
        <H2 style={text}>الأسبوع</H2>
        <P muted style={text}>
          الساعة بنظام ٢٤ ساعة، ومثال: من 10:00 لـ 23:00. لو المحل بيقفل بعد نص الليل اكتب 02:00 — النظام بيفهمها.
        </P>
        <Divider />
        {WEEK_ORDER.map((day) => {
          const row = days.find((entry) => entry.weekday === day.weekday) ?? {
            weekday: day.weekday,
            is_closed: false,
            opens_at: '',
            closes_at: '',
          };
          return (
            <View key={day.weekday} style={{ gap: 8, paddingVertical: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={[text, { flex: 1, fontWeight: '800', fontSize: 14 }]}>{day.ar}</Text>
                <Btn
                  label={row.is_closed ? 'مقفول' : 'مفتوح'}
                  kind={row.is_closed ? 'danger' : 'ok'}
                  small
                  onPress={() => patch(day.weekday, { is_closed: !row.is_closed })}
                />
              </View>
              {row.is_closed ? (
                <P muted style={text}>
                  مفيش استقبال طلبات اليوم ده.
                </P>
              ) : (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Field
                      label="من"
                      value={shortTime(row.opens_at)}
                      onChangeText={(value) => patch(day.weekday, { opens_at: value })}
                      placeholder="10:00"
                      keyboardType="numbers-and-punctuation"
                      textAlign="center"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field
                      label="لـ"
                      value={shortTime(row.closes_at)}
                      onChangeText={(value) => patch(day.weekday, { closes_at: value })}
                      placeholder="23:00"
                      keyboardType="numbers-and-punctuation"
                      textAlign="center"
                    />
                  </View>
                </View>
              )}
            </View>
          );
        })}
      </Card>

      <Btn label="احفظ المواعيد" full busy={busy} onPress={() => void save()} />
      {hasHours ? <Btn label="امسح المواعيد (المحل يبقى مفتوح دايماً)" kind="secondary" full busy={busy} onPress={() => void clear()} /> : null}

      <P muted style={text}>
        المواعيد بتوقف الطلبات الجديدة بس. أي أوردر اتقبل قبل كده بيكمل لحد باب العميل، ومحدش بيخسر حاجة.
      </P>
    </Screen>
  );
}
