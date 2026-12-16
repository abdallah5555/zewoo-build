import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, Divider, Field, H1, H2, Loading, Note, P, Screen, SectionTitle } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { color, money, radius, space, type as T } from '../../src/design/tokens';
import { useAuth } from '../../src/lib/auth';
import { egp } from '../../src/lib/format';
import {
  bpsPercent,
  fleetAddDriver,
  fleetMe,
  fleetReactivateDriver,
  fleetRemoveDriver,
  fleetSetRate,
  fleetStatement,
  type FleetMe,
  type FleetStatement,
} from '../../src/lib/fleet';
import { readableDbError } from '../../src/lib/messages';
import { reportHandled } from '../../src/lib/errorReport';
import { useI18n } from '../../src/lib/i18n';

/**
 * سطر واحد: العنوان على اليمين والقيمة على الشمال، فكل القيم بتقع على نفس الخط.
 * مكوّن الصف بتاع الديزاين ب يحط القيمة تحت العنوان، وده اللي كان بيخلي الأرقام مش متساوية.
 */
function Line({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const { row } = useI18n();
  return (
    <View style={[row, { alignItems: 'center', justifyContent: 'space-between', gap: 12 }]}>
      <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted }}>{label}</Text>
      <Text style={{ fontSize: 14.5, fontWeight: '800', color: tone ?? color.ink }}>{value}</Text>
    </View>
  );
}

/** آخر ٣٠ يوم، من أول اليوم */
function window30(): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 29);
  from.setHours(0, 0, 0, 0);
  return { from: from.toISOString(), to: to.toISOString() };
}

export default function CaptainHome() {
  const { profile, signOut } = useAuth();
  const router = useRouter();
  const [me, setMe] = useState<FleetMe | null>(null);
  const [statement, setStatement] = useState<FleetStatement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rateDraft, setRateDraft] = useState('');
  const [phone, setPhone] = useState('');
  const [rateNote, setRateNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const mine = await fleetMe();
      setMe(mine);
      const { from, to } = window30();
      setStatement(await fleetStatement(from, to));
    } catch (e: any) {
      reportHandled('captain screen', e);
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل أرقام الأسطول'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const rate = me?.fleet.commission_bps ?? 0;

  const totals = statement?.totals ?? { orders: 0, gross_cents: 0, captain_cut_cents: 0, platform_cut_cents: 0 };
  const drivers = statement?.drivers ?? [];

  const peak = useMemo(
    () => Math.max(1, ...(statement?.days ?? []).map((d) => d.orders)),
    [statement],
  );

  async function saveRate() {
    const n = Number(rateDraft.trim());
    if (Number.isNaN(n) || n < 0 || n > 50) {
      setError('اكتب نسبة بين ٠ و٥٠.');
      return;
    }
    setError(null);
    setRateNote(null);
    setBusy('rate');
    try {
      await fleetSetRate(Math.round(n * 100));
      setRateDraft('');
      await load();
      // الضغطة كانت بتبعت نفس النسبة فالسيرفر مش بيغيّر حاجة، والشاشة كانت
      // ساكتة خالص فالقائد مش عارف اتحفظت ولا لأ. بنقول اللي حصل.
      setRateNote(
        Math.round(n * 100) === rate
          ? `النسبة ${n}٪ هي هي، ومتسجلة عندنا.`
          : `اتحفظت: النسبة بقت ${n}٪.`,
      );
    } catch (e: any) {
      reportHandled('captain screen', e);
      setError(readableDbError(e?.message ?? 'النسبة ماتحفظتش'));
    } finally {
      setBusy(null);
    }
  }

  async function addDriver() {
    const clean = phone.trim();
    if (!clean) return;
    setBusy('add');
    setError(null);
    try {
      await fleetAddDriver(clean);
      setPhone('');
      await load();
    } catch (e: any) {
      reportHandled('captain screen', e);
      const code = String(e?.message ?? '');
      // «Key (courier_id) already exists»: المندوب كان في الأسطول واتشال، والسيرفر
      // بيسيبه صف ميت. بنرجّعه بدل ما الضغطة تموت من غير ما نقول حاجة.
      const wasRemoved = /duplicate key|already exists/i.test(code);
      if (wasRemoved) {
        try {
          const back = courierIdFromDuplicate(code);
          if (back && (await fleetReactivateDriver(back))) {
            setPhone('');
            await load();
            return;
          }
        } catch (again: any) {
          setError(readableDbError(String(again?.message ?? '')));
          return;
        }
        setError('المندوب ده اتشال من الأسطول قبل كده، ومش قادرين نرجّعه من هنا. كلّمنا.');
        return;
      }
      setError(
        code.includes('NOT_A_COURIER')
          ? 'الرقم ده مش حساب مندوب.'
          : code.includes('ALREADY_IN_FLEET')
            ? 'المندوب ده في أسطول بالفعل.'
            : code.includes('NO_SUCH_ACCOUNT')
              ? 'مفيش حساب بالرقم ده.'
              : readableDbError(code || 'المندوب ماضافش'),
      );
    } finally {
      setBusy(null);
    }
  }

  /** المفتاح المكرر بييجي في رسالة الخطأ نفسه: Key (courier_id)=(uuid) already exists. */
  function courierIdFromDuplicate(message: string): string | null {
    const hit = message.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    return hit ? hit[0] : null;
  }

  async function removeDriver(id: string) {
    setBusy(id);
    try {
      await fleetRemoveDriver(id);
      await load();
    } catch (e: any) {
      reportHandled('captain screen', e);
      setError(readableDbError(e?.message ?? 'المندوب ماشالش'));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading label="بتحممّل الأسطول" />;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <H1>{me?.fleet.name ?? 'أسطولي'}</H1>
          <P muted>{profile?.full_name ?? ''} · قائد أسطول</P>
        </View>
        <Btn label="خروج" kind="secondary" small onPress={signOut} />
      </View>

      {error ? <Note tone="danger">{error}</Note> : null}

      <Card>
        <Line label="مناديب في الأسطول" value={String(me?.drivers_count ?? 0)} />
        <Divider />
        <Line label="أوردرات وصلت" value={String(me?.orders_count ?? 0)} />
        <Divider />
        <Line label="نسبتي" value={bpsPercent(rate)} tone={color.primaryDark} />
      </Card>

      <Card>
        <H2>آخر ٣٠ يوم</H2>
        <Line label="أوردرات" value={String(totals.orders)} />
        <Line label="اللي مناديبي كسبوه" value={egp(totals.gross_cents)} tone={money.neutral} />
        <Line label="نصيبي" value={egp(totals.captain_cut_cents)} tone={money.owed} />
        <Line label="نصيب المنصة" value={egp(totals.platform_cut_cents)} tone={money.neutral} />
        <Note tone="warn">
          الأرقام دي محسوبة من الأوردرات اللي اتسلّمت. مفيش حاجة بتتخصم من حد تلقائيًا،
          النسبة اللي بتظهر هنا هي اللي ليك، وبتتحصل بينك وبين منادييك زي ما انتوا متفقين.
        </Note>
      </Card>

      {statement?.days?.length ? (
        <Card>
          <H2>الأوردرات يوم بيوم</H2>
          {statement.days.map((d) => (
            <View key={d.day} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: color.faint, width: 58, textAlign: 'right' }}>
                {new Date(d.day).toLocaleDateString('ar-EG', { day: '2-digit', month: '2-digit' })}
              </Text>
              <View style={{ flex: 1, height: 16, borderRadius: 8, backgroundColor: color.surfaceAlt, overflow: 'hidden' }}>
                <View
                  style={{
                    width: `${Math.round((d.orders / peak) * 100)}%`,
                    height: '100%',
                    backgroundColor: color.primary,
                    borderRadius: 8,
                  }}
                />
              </View>
              <Text style={{ fontSize: 12, fontWeight: '800', color: color.ink, width: 26 }}>{d.orders}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      <SectionTitle>مناديبي</SectionTitle>
      {drivers.length === 0 ? (
        <Note>مفيش مناديب في الأسطول لسه. ضيف رقم مندوب تحت.</Note>
      ) : null}
      {drivers.map((d) => (
        <Card key={d.courier_id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>{d.full_name ?? 'بدون اسم'}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.faint, writingDirection: 'ltr', textAlign: 'right' }}>
                {d.phone ?? ''}
              </Text>
            </View>
            <Badge label={`${d.orders} أوردر`} tone="chip" />
          </View>
          <Line label="كسب المندوب" value={egp(d.gross_cents)} tone={money.neutral} />
          <Line label={`نصيبي · ${bpsPercent(rate)} — لسه مش متخصوم`} value={egp(d.captain_cut_cents)} tone={money.owed} />
          <Btn label="شيله من الأسطول" kind="secondary" small busy={busy === d.courier_id} onPress={() => removeDriver(d.courier_id)} />
        </Card>
      ))}

      {drivers.length > 0 ? (
        <Note>
          نصيبك فوق محسوب للعرض بس. مفيش حاجة بتتخصم من فلوس المندوب دلوقتي: شاشته هو
          بتوريه كسبه كامل، والخصم الحقيقي هيتعمل في مكان واحد مع باقي حسابات المحفظة.
        </Note>
      ) : null}

      <Card>
        <H2>ضيف مندوب</H2>
        <P muted>رقم الموبايل اللي المندوب مسجل بيه في التطبيق.</P>
        <Field label="رقم المندوب" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="01012345678" />
        <Btn label="ضيفه للأسطول" busy={busy === 'add'} disabled={!phone.trim()} onPress={addDriver} />
      </Card>

      <Card>
        <H2>نسبتي من كل أوردر</H2>
        <P muted>
          انت اللي بتحددها. النسبة بتتحسب على اللي المندوب كسبه في الأوردر، وبتظهر له هو كمان
          في شاشته. للحساب بس — مش بتتخصم من فلوسه لحد ما الخصم يشتغل.
        </P>
        <Field
          label="النسبة ٪"
          value={rateDraft}
          onChangeText={(v) => { setRateDraft(v); setRateNote(null); }}
          keyboardType="numeric"
          placeholder={String(rate / 100)}
        />
        <Btn label="احفظ النسبة" busy={busy === 'rate'} disabled={!rateDraft.trim()} onPress={saveRate} />
        {rateNote ? <Note tone="ok">{rateNote}</Note> : null}
      </Card>

      <Btn label="خروج من الحساب" kind="secondary" onPress={signOut} />
    </Screen>
  );
}
