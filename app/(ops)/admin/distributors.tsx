import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Field, Note } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { egp } from '../../../src/lib/format';
import { readableDbError } from '../../../src/lib/messages';
import { bpsPercent } from '../../../src/lib/fleet';
import { opsDistributors, opsDistributorAddByPhone, opsMarkDistributorPaid, opsUpdateDistributor, type OpsDistributor } from '../../../src/lib/distributors';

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
      setNotice(`اتعمل موزّع بكود ${created.code}`);
      await load();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  const totalDue = rows.reduce((sum, r) => sum + (r.earnings?.due_cents ?? 0), 0);

  return (
    <AdminShell title="الموزّعين" subtitle={`${rows.length} موزّع`} actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}>
      {error ? <Note tone="danger">{error}</Note> : null}
      {notice ? <Note tone="ok">{notice}</Note> : null}

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.ink }}>حوّل حساب موجود لموزّع برقمه</Text>
        <Field label="رقم الموبايل" value={newPhone} onChangeText={setNewPhone} keyboardType="phone-pad" placeholder="01xxxxxxxxx" />
        <Field label="الاسم (اختياري)" value={newName} onChangeText={setNewName} placeholder="اسم الموزّع" />
        <Btn label="حوّله موزّع" small busy={busy === 'new'} disabled={!newPhone.trim()} onPress={addByPhone} />
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="موزّعين" value={String(rows.length)} hint="كود لكل واحد" />
        <Kpi label="مستحق" value={egp(totalDue)} hint="يبدأ ١ مارس" tone="owed" />
      </View>

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
          الموزّع بياخد نسبته من نصيبنا على أوردرات الناس اللي جابهم (١٠٪ من المشوار + ١٠٪ من أكل البيتي)،
          مش من إجمالي الأوردر. الافتراضي ٧٠٪ و٢٠٪، وكل موزّع بيتعدل لوحده. الدفع مسقوف بالمستحق —
          مينفعش يتسجل أكبر منه — والدفع الجزئي مسموح. كله مقفول لحد ١ مارس.
        </Text>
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
