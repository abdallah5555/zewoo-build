import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Divider, Field, H2, Note, P, SectionTitle, Toggle } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color, money } from '../../../src/design/tokens';
import { bpsPercent } from '../../../src/lib/fleet';
import { readableDbError } from '../../../src/lib/messages';
import {
  opsDeleteDiscountCode,
  opsRates,
  opsSaveDiscountCode,
  opsSetRates,
  type DiscountCode,
  type OpsRates,
} from '../../../src/lib/rates';

type Draft = {
  id: string | null;
  code: string;
  percent: string;
  maxUses: string;
  expires: string;
  isActive: boolean;
};

const EMPTY_DRAFT: Draft = { id: null, code: '', percent: '', maxUses: '', expires: '', isActive: true };

/** ١٢٫٥ → 1250 */
function toBps(value: string): number | null {
  const n = Number(value.replace(',', '.').trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function bpsToInput(bps: number): string {
  const pct = bps / 100;
  return Number.isInteger(pct) ? String(pct) : String(pct);
}

export default function AdminRates() {
  const [data, setData] = useState<OpsRates | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [orderOn, setOrderOn] = useState(false);
  const [orderValue, setOrderValue] = useState('');
  const [captainOn, setCaptainOn] = useState(false);
  const [captainValue, setCaptainValue] = useState('');
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);

  const load = useCallback(async () => {
    try {
      setError(null);
      const next = await opsRates();
      setData(next);
      setOrderOn(next.order_commission_enabled);
      setOrderValue(next.order_commission_bps ? bpsToInput(next.order_commission_bps) : '');
      setCaptainOn(next.captain_commission_enabled);
      setCaptainValue(next.captain_commission_bps ? bpsToInput(next.captain_commission_bps) : '');
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function saveRates() {
    setBusy('rates');
    setError(null);
    setSaved(null);
    try {
      const orderBps = orderOn ? toBps(orderValue) : 0;
      const captainBps = captainOn ? toBps(captainValue) : 0;
      if (orderOn && orderBps === null) throw new Error('اكتب نسبة صحيحة للنسبة على الأوردر، أو اقفل المفتاح.');
      if (captainOn && captainBps === null) throw new Error('اكتب نسبة صحيحة لنصيب قائد الأسطول، أو اقفل المفتاح.');
      await opsSetRates({
        order_enabled: orderOn,
        order_bps: orderBps ?? 0,
        captain_enabled: captainOn,
        captain_bps: captainBps ?? 0,
      });
      await load();
      setSaved('النسب اتحفظت. لسه مفيش حاجة بتتخصم، دي أرقام بس.');
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  async function saveCode() {
    setBusy('code');
    setError(null);
    setSaved(null);
    try {
      const percentBps = toBps(draft.percent);
      if (draft.code.trim().length < 3) throw new Error('الكود لازم ٣ حروف على الأقل.');
      if (percentBps === null) throw new Error('اكتب نسبة الخصم.');
      const maxUses = draft.maxUses.trim() ? Number(draft.maxUses.trim()) : null;
      if (maxUses !== null && (!Number.isFinite(maxUses) || maxUses < 1)) throw new Error('عدد الاستخدامات لازم رقم أكبر من صفر.');
      const expires = draft.expires.trim() ? draft.expires.trim() : null;
      if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) throw new Error('تاريخ الانتهاء بالشكل ده: 2027-01-31');
      await opsSaveDiscountCode({
        id: draft.id,
        code: draft.code.trim().toUpperCase(),
        percent_bps: percentBps,
        max_uses: maxUses,
        expires_at: expires,
        is_active: draft.isActive,
      });
      setDraft(EMPTY_DRAFT);
      await load();
      setSaved('الكود اتحفظ.');
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  async function toggleCode(row: DiscountCode) {
    setBusy(row.id);
    setError(null);
    try {
      await opsSaveDiscountCode({
        id: row.id,
        code: row.code,
        percent_bps: row.percent_bps,
        max_uses: row.max_uses,
        expires_at: row.expires_at,
        is_active: !row.is_active,
      });
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  async function removeCode(row: DiscountCode) {
    setBusy(row.id);
    setError(null);
    try {
      await opsDeleteDiscountCode(row.id);
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  function edit(row: DiscountCode) {
    setDraft({
      id: row.id,
      code: row.code,
      percent: bpsToInput(row.percent_bps),
      maxUses: row.max_uses ? String(row.max_uses) : '',
      expires: row.expires_at ? row.expires_at.slice(0, 10) : '',
      isActive: row.is_active,
    });
  }

  const codes = data?.codes ?? [];
  const liveCodes = codes.filter((row) => row.is_active).length;
  const totalUses = codes.reduce((sum, row) => sum + row.uses, 0);
  const anyOn = (data?.order_commission_enabled ?? false) || (data?.captain_commission_enabled ?? false);

  return (
    <AdminShell
      title="النسب والخصومات"
      subtitle={anyOn ? 'فيه نسب مفتوحة' : 'كله مقفول وعلى صفر'}
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}
      {saved ? <Note tone="ok">{saved}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="نسبة الأوردر" value={bpsPercent(data?.order_commission_bps ?? 0)} tone={data?.order_commission_enabled ? 'owed' : 'neutral'} hint={data?.order_commission_enabled ? 'مفتوحة' : 'مقفولة'} />
        <Kpi label="من نصيب الكابتن" value={bpsPercent(data?.captain_commission_bps ?? 0)} tone={data?.captain_commission_enabled ? 'owed' : 'neutral'} hint={data?.captain_commission_enabled ? 'مفتوحة' : 'مقفولة'} />
        <Kpi label="أكواد شغالة" value={String(liveCodes)} hint={`${codes.length} كود إجمالي`} />
        <Kpi label="استخدامات" value={String(totalUses)} hint="على كل الأكواد" tone="earned" />
      </View>

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
          كل حاجة هنا مقفولة وعلى صفر لحد ١ مارس. مفيش أي فلوس بتتخصم من حد، لا من المحل ولا من المندوب ولا من
          الكابتن، لحد ١ مارس ولحد ما إنت تفتح المفتاح بنفسك. الأرقام اللي بتتحفظ هنا هي اللي هتتطبق بعد كده
          (مندوب ١٠٪ من مشواره · أكل بيتي ١٠٪ من سعر الأكل بس · محل اشتراك ٣٠٠ في الشهر).
        </Text>
      </Card>

      <SectionTitle>نسبة المنصة على الأوردر</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: color.ink }}>
              {orderOn ? 'مفتوحة' : 'مقفولة'}
            </Text>
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted }}>
              بتتحسب على قيمة التوصيل اللي العميل بيدفعها، مش على تمن الأكل.
            </Text>
          </View>
          <Toggle value={orderOn} onChange={setOrderOn} />
        </View>
        <Divider />
        <Field
          label="النسبة ٪"
          value={orderValue}
          onChangeText={setOrderValue}
          keyboardType="numeric"
          placeholder="0"
          editable={orderOn}
        />
        {!orderOn ? <P muted>المفتاح مقفول، النسبة مش هتتحسب.</P> : null}
      </Card>

      <SectionTitle>نسبة المنصة من نصيب قائد الأسطول</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: color.ink }}>
              {captainOn ? 'مفتوحة' : 'مقفولة'}
            </Text>
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted }}>
              بتتحسب على النسبة اللي قائد الأسطول بياخدها، مش على فلوس المندوب.
            </Text>
          </View>
          <Toggle value={captainOn} onChange={setCaptainOn} />
        </View>
        <Divider />
        <Field
          label="النسبة ٪"
          value={captainValue}
          onChangeText={setCaptainValue}
          keyboardType="numeric"
          placeholder="0"
          editable={captainOn}
        />
        {!captainOn ? <P muted>المفتاح مقفول، النسبة مش هتتحسب.</P> : null}
      </Card>

      <Btn label="احفظ النسب" busy={busy === 'rates'} onPress={saveRates} />

      <SectionTitle>{draft.id ? 'تعديل كود خصم' : 'كود خصم جديد'}</SectionTitle>
      <Card>
        <P muted>
          الخصم بيتحسب على قيمة التوصيل بس، والمنصة هي اللي بتتحمله، فالمحل ما بيقلّش منه حاجة.
        </P>
        <Field label="الكود" value={draft.code} onChangeText={(v) => setDraft({ ...draft, code: v.toUpperCase() })} placeholder="WELCOME10" />
        <Field label="نسبة الخصم ٪" value={draft.percent} onChangeText={(v) => setDraft({ ...draft, percent: v })} keyboardType="numeric" placeholder="10" />
        <Field label="أقصى عدد استخدامات (اختياري)" value={draft.maxUses} onChangeText={(v) => setDraft({ ...draft, maxUses: v })} keyboardType="numeric" placeholder="مفتوح" />
        <Field label="تاريخ الانتهاء (اختياري)" value={draft.expires} onChangeText={(v) => setDraft({ ...draft, expires: v })} placeholder="2027-01-31" />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>الكود شغال</Text>
          <Toggle value={draft.isActive} onChange={(v) => setDraft({ ...draft, isActive: v })} />
        </View>
        <Btn label={draft.id ? 'احفظ التعديل' : 'اعمل الكود'} busy={busy === 'code'} onPress={saveCode} />
        {draft.id ? <Btn label="إلغاء التعديل" kind="ghost" small onPress={() => setDraft(EMPTY_DRAFT)} /> : null}
      </Card>

      <SectionTitle>الأكواد</SectionTitle>
      {!loading && codes.length === 0 ? <Note>مفيش أكواد لسه. اعمل أول كود من فوق.</Note> : null}
      {codes.map((row) => {
        const expired = row.expires_at ? new Date(row.expires_at).getTime() < Date.now() : false;
        const usedUp = row.max_uses !== null && row.uses >= row.max_uses;
        return (
          <Card key={row.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: color.ink, writingDirection: 'ltr', textAlign: 'right' }}>
                  {row.code}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }}>
                  خصم {bpsPercent(row.percent_bps)} على التوصيل · مرة لكل عميل
                </Text>
              </View>
              <Badge
                label={!row.is_active ? 'مقفول' : expired ? 'منتهي' : usedUp ? 'خلص استخدامه' : 'شغال'}
                tone={!row.is_active ? 'chip' : expired || usedUp ? 'warn' : 'ok'}
              />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>استخدامات</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: money.neutral }}>
                  {row.uses}{row.max_uses !== null ? ` / ${row.max_uses}` : ''}
                </Text>
              </View>
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>عملاء استخدموه</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: money.neutral }}>{row.customers}</Text>
              </View>
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>بينتهي</Text>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.muted }}>
                  {row.expires_at ? new Date(row.expires_at).toLocaleDateString('ar-EG', { dateStyle: 'short' }) : 'مفتوح'}
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Btn label={row.is_active ? 'اقفله' : 'شغّله'} kind="secondary" small busy={busy === row.id} onPress={() => toggleCode(row)} />
              <Btn label="عدّل" kind="ghost" small onPress={() => edit(row)} />
              <Btn label="امسحه" kind="ghost" small busy={busy === row.id} onPress={() => removeCode(row)} />
            </View>
          </Card>
        );
      })}
    </AdminShell>
  );
}
