import { useCallback, useState } from 'react';
import { Linking, Platform, Share, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Field, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { readableDbError } from '../../../src/lib/messages';
import { bpsPercent } from '../../../src/lib/fleet';
import { joinInviteText, joinLink, opsDistributors, opsDistributorAddByPhone, opsDistributorLookupPhone, opsMarkDistributorPaid, opsUpdateDistributor, type OpsDistributor, type DistributorPhoneLookup } from '../../../src/lib/distributors';

/** الموزّعين: كل واحد بكوده ونسبته وناسه ومستحقه، وزر «تم الدفع». */
export default function AdminDistributors() {
  const [rows, setRows] = useState<OpsDistributor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editOrder, setEditOrder] = useState('');
  const [editSub, setEditSub] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  // صاحب الرقم قبل التحويل: الاسم والحالة. مفيش تحويل قبل ما الأوبس تشوفهم.
  const [lookup, setLookup] = useState<DistributorPhoneLookup | null>(null);
  const [linkCopied, setLinkCopied] = useState<string | null>(null);
  // كود الموزّع اللي اتعمل دلوقتي — اللينك بيظهر في نفس المكان، مش تحت في آخر الصفحة.
  const [created, setCreated] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setRows(await opsDistributors());
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function pay(id: string) {
    const raw = (drafts[id] ?? '').trim();
    const n = Number(raw);
    if (Number.isNaN(n) || n <= 0) {
      setError('اكتب مبلغ صحيح بالجنيه.');
      return;
    }
    setError(null);
    setBusy(id);
    try {
      await opsMarkDistributorPaid(id, Math.round(n * 100), 'دفعة من صفحة الموزّعين');
      setDrafts((d) => ({ ...d, [id]: '' }));
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  function openEdit(d: OpsDistributor) {
    setEditing(d.id);
    setEditName(d.display_name ?? '');
    setEditCode(d.code);
    setEditOrder(String(Math.round(d.order_share_bps / 100)));
    setEditSub(String(Math.round(d.subscription_share_bps / 100)));
  }

  async function saveEdit(id: string) {
    const order = Number(editOrder);
    const sub = Number(editSub);
    if (Number.isNaN(order) || order < 0 || order > 100 || Number.isNaN(sub) || sub < 0 || sub > 100) {
      setError('النسبة لازم تكون بين ٠ و١٠٠.');
      return;
    }
    setError(null);
    setBusy(id);
    try {
      await opsUpdateDistributor(id, {
        name: editName.trim() || undefined,
        code: editCode.trim() ? editCode.trim().toUpperCase() : undefined,
        orderShareBps: Math.round(order * 100),
        subscriptionShareBps: Math.round(sub * 100),
      });
      setEditing(null);
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  /** خطوة أولى: مين صاحب الرقم ده؟ مفيش تحويل قبل ما الأوبس تشوف الاسم. */
  async function checkPhone() {
    const phone = newPhone.trim();
    if (phone.replace(/[^0-9]/g, '').length < 10) {
      setError('اكتب رقم موبايل صحيح بالكامل.');
      return;
    }
    setError(null);
    setNotice(null);
    setBusy('check');
    try {
      setLookup(await opsDistributorLookupPhone(phone));
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  /** خطوة تانية: التحويل نفسه، بعد ما الاسم ظهر. */
  async function addByPhone() {
    const phone = newPhone.trim();
    if (phone.replace(/[^0-9]/g, '').length < 10) {
      setError('اكتب رقم موبايل صحيح بالكامل.');
      return;
    }
    setError(null);
    setBusy('new');
    try {
      const created = await opsDistributorAddByPhone(phone, newName.trim() || undefined);
      setNewPhone('');
      setNewName('');
      setLookup(null);
      setNotice(`اتعمل موزّع بكود ${created.code}`);
      setCreated(created.code);
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  /** «اتنسخ» بتفضل ظاهرة ثانيتين وبعدها ترجع، عشان تبان إنها حصلت فعلًا. */
  function flashCopied(tag: string) {
    setLinkCopied(tag);
    setTimeout(() => setLinkCopied((current) => (current === tag ? null : current)), 2000);
  }

  /** النسخ بيشتغل على الويب بس — على التطبيق مفيش clipboard، فبنعرض زرار الإرسال لوحده. */
  const canCopy = Platform.OS === 'web';

  async function copyText(value: string, tag: string) {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        flashCopied(tag);
      }
    } catch {
      setLinkCopied(null);
    }
  }

  /**
   * زرار واحد يبعت اللينك: على الموبايل بيفتح شيت المشاركة (واتساب وغيره)،
   * وعلى الويب بنفتح واتساب بالنص جاهز. مفيش كتابة بإيد.
   */
  async function shareLink(code: string) {
    const message = joinInviteText(code);
    try {
      if (Platform.OS === 'web') {
        const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { share?: (d: { title?: string; text?: string }) => Promise<void> }) : null;
        if (nav?.share) {
          await nav.share({ title: 'زيو دليفري', text: message });
          return;
        }
        if (typeof window !== 'undefined') {
          window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
        }
        return;
      }
      await Share.share({ message });
    } catch {
      // المستخدم قفل شيت المشاركة — مش خطأ.
    }
  }

  const totalDue = rows.reduce((sum, r) => sum + (r.earnings?.due_cents ?? 0), 0);

  return (
    <AdminShell title="الموزّعين" subtitle={`${rows.length} موزّع`} actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}>
      {error ? <Note tone="danger">{error}</Note> : null}
      {notice ? <Note tone="ok">{notice}</Note> : null}

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.ink }}>حوّل حساب موجود لموزّع برقمه</Text>
        <Field
          label="رقم الموبايل"
          value={newPhone}
          onChangeText={(v) => {
            setNewPhone(v);
            setLookup(null);
            setError(null);
          }}
          keyboardType="phone-pad"
          placeholder="01xxxxxxxxx"
        />
        {lookup === null ? (
          <Btn label="اتأكد من الرقم" small busy={busy === 'check'} onPress={checkPhone} />
        ) : !lookup.found ? (
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: color.danger, lineHeight: 22 }}>
              الرقم ده مش مسجل في التطبيق لسه — خليه ينزّل التطبيق ويسجل بنفس الرقم الأول، وبعدها حوّله موزّع.
            </Text>
            <Btn
              label={linkCopied === 'download' ? 'اتنسخ' : 'انسخ لينك التحميل'}
              kind="secondary"
              small
              onPress={() => copyText('https://delivery-updates.pages.dev/apk', 'download')}
            />
          </View>
        ) : lookup.is_distributor ? (
          <Text style={{ fontSize: 13, fontWeight: '700', color: color.ink, lineHeight: 22 }}>
            الرقم ده موزّع خلاص: {lookup.distributor_name ?? lookup.full_name ?? 'بدون اسم'} — كود {lookup.distributor_code}
          </Text>
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: color.ink }}>
              {lookup.full_name ?? 'بدون اسم'}
            </Text>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
              الرقم مسجل باسم الشخص ده ({lookup.role ?? '—'}). اتأكد إنه هو قبل التحويل.
            </Text>
            <Field label="الاسم (اختياري)" value={newName} onChangeText={setNewName} placeholder="اسم الموزّع" />
            <Btn label="أكّد التحويل لموزّع" small busy={busy === 'new'} onPress={addByPhone} />
          </View>
        )}
      </Card>

      {/* بعد التحويل: الكود واللينك وزرار الإرسال في نفس المكان، عشان عبدالله
          يعمل الموزّع ويبعتله اللينك من غير ما ينزل يدوّر عليه تحت. */}
      {created ? (
        <Card>
          <Text style={{ fontSize: 13, fontWeight: '800', color: color.ink }}>اتعمل موزّع بكود {created} — ابعتله اللينك</Text>
          <Text
            selectable
            style={{ fontSize: 12.5, fontWeight: '700', color: color.ink, fontFamily: 'monospace' }}
            numberOfLines={2}
          >
            {joinLink(created)}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {canCopy ? (
              <Btn label={linkCopied === 'new' ? 'اتنسخ' : 'انسخ اللينك'} kind="secondary" small onPress={() => copyText(joinLink(created), 'new')} />
            ) : null}
            <Btn label="ابعته على واتساب" small onPress={() => shareLink(created)} />
          </View>
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="موزّعين" value={String(rows.length)} hint="كود لكل واحد" />
        <Kpi label="مستحق" value={egp(totalDue)} hint="يبدأ ١ مارس" tone="owed" />
      </View>

      <Card>
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
            الموزّع بياخد نسبته من نصيبنا، مش من إجمالي الأوردر: ١٠٪ من المشوار + ١٠٪ من أكل البيتي.
          </Text>
          <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
            الافتراضي ٧٠٪ من الأوردرات و٢٠٪ من الاشتراك، وكل موزّع بيتعدل لوحده.
          </Text>
          <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
            الدفع مسقوف بالمستحق — مش أكبر منه — والجزئي مسموح. كله مقفول لحد ١ مارس.
          </Text>
        </View>
      </Card>

      {!loading && rows.length === 0 ? <Note>مفيش موزّعين لسه.</Note> : null}

      {rows.map((d) => (
        <Card key={d.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 14.5, fontWeight: '800', color: color.ink }} numberOfLines={1}>
                {d.display_name?.trim() || d.code}
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }} numberOfLines={1}>
                كود {d.code} · {d.profile_phone ?? ''}
              </Text>
            </View>
            <Badge label={d.is_active ? 'شغال' : 'موقوف'} tone={d.is_active ? 'ok' : 'danger'} />
          </View>

          {/* لينك الموزّع كامل وظاهر: عبدالله بيدوس زرار واحد ويبعته، من غير ما
              يكتب الصيغة بإيده ولا يفكر فيها. بيتحدّث لوحده لو الكود اتغير. */}
          <View style={{ gap: 6 }}>
            <Text
              selectable
              style={{ fontSize: 12.5, fontWeight: '700', color: color.ink, fontFamily: 'monospace' }}
              numberOfLines={2}
            >
              {joinLink(d.code)}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {canCopy ? (
                <Btn
                  label={linkCopied === d.id ? 'اتنسخ' : 'انسخ اللينك'}
                  kind="secondary"
                  small
                  onPress={() => copyText(joinLink(d.code), d.id)}
                />
              ) : null}
              <Btn label="ابعته على واتساب" small onPress={() => shareLink(d.code)} />
            </View>
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>من الأوردرات</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{bpsPercent(d.order_share_bps)}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>من الاشتراك</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{bpsPercent(d.subscription_share_bps)}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>ناسه</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{d.people}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>نصيبنا</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{egp(d.earnings?.platform_share_cents ?? 0)}</Text>
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>الباقي عليه</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{egp(d.earnings?.due_cents ?? 0)}</Text>
              {d.earnings?.payable ? null : (
                <Text style={{ fontSize: 11, fontWeight: '600', color: color.muted }}>يبدأ ١ مارس</Text>
              )}
            </View>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: color.faint }}>اتدفع</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{egp(d.paid_total_cents)}</Text>
              {d.last_paid_at ? (
                <Text style={{ fontSize: 11, fontWeight: '600', color: color.muted }}>
                  آخر دفعة {egp(d.last_paid_cents ?? 0)} · {new Date(d.last_paid_at).toLocaleDateString('ar-EG')}
                </Text>
              ) : null}
            </View>
          </View>

          {d.people_names && d.people_names.length > 0 ? (
            <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }}>
              {`الناس: ${d.people_names.slice(0, 8).join(' · ')}${d.people_names.length > 8 ? ` و${d.people_names.length - 8} كمان` : ''}`}
            </Text>
          ) : (
            <Text style={{ fontSize: 12, fontWeight: '600', color: color.faint }}>لسه محدش جاله.</Text>
          )}

          {editing === d.id ? (
            <View style={{ gap: 8 }}>
              <Field label="الاسم" value={editName} onChangeText={setEditName} />
              <Field label="الكود" value={editCode} onChangeText={(v) => setEditCode(v.toUpperCase())} autoCapitalize="characters" />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Field label="نسبته من الأوردر %" value={editOrder} onChangeText={setEditOrder} keyboardType="numeric" />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="نسبته من الاشتراك %" value={editSub} onChangeText={setEditSub} keyboardType="numeric" />
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn label="حفظ" small busy={busy === d.id} onPress={() => saveEdit(d.id)} />
                <Btn label="إلغاء" kind="secondary" small onPress={() => setEditing(null)} />
              </View>
            </View>
          ) : (
            <Btn label="تعديل الاسم والكود والنسب" kind="secondary" small onPress={() => openEdit(d)} />
          )}

          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="المبلغ المدفوع (جنيه)"
                value={drafts[d.id] ?? ''}
                onChangeText={(v) => setDrafts((s) => ({ ...s, [d.id]: v }))}
                keyboardType="numeric"
                placeholder="0"
              />
            </View>
            <Btn label="تم الدفع" small busy={busy === d.id} disabled={!(drafts[d.id] ?? '').trim()} onPress={() => pay(d.id)} />
          </View>
        </Card>
      ))}
    </AdminShell>
  );
}
