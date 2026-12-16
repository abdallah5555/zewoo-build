import { DocImage } from '../../../src/components/DocImage';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Badge, Btn, Card, Field, Note, P, Row } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import {
  opsCourierApplications,
  opsDecideCourierApplication,
  type OpsCourierApplication,
} from '../../../src/lib/opsAdmin';
import { supabase } from '../../../src/lib/supabase';
import { courierDocGroups, courierDocs, SHOP_DOCS, type DocGroup } from '../../../src/lib/review';
import { missingDocuments } from '../../../src/lib/documents';

const VEHICLE_AR: Record<string, string> = { bicycle: 'عجلة', motorcycle: 'موتوسيكل' };
// الاسم من نفس القايمة اللي المندوب شافها وهو بيرفع، مش قايمة تانية جنبها.
const DOC_AR: Record<string, string> = Object.fromEntries(
  [...courierDocs('motorcycle'), ...courierDocs('bicycle'), ...SHOP_DOCS].map((doc) => [doc.kind, doc.ar]),
);
DOC_AR.motorcycle_licence = 'رخصة الموتوسيكل';
DOC_AR.driving_licence = 'رخصة القيادة';

/**
 * التقسيم اللي المراجع بيشتغل بيه. للموتوسيكل الترتيب مقصود: رقم اللوحة
 * المكتوب، وصورة اللوحة، ورخصة الموتوسيكل، وأربع صور العجلة — كلهم في بلوك
 * واحد وبالترتيب اللي المطابقة بتتعمل بيه، عشان الاختلاف يتشاف مش يتدوّر عليه.
 * الرخصة مابتتكررش في مكان تاني.
 */
function opsDocGroups(vehicle: string | null | undefined): DocGroup[] {
  if (vehicle !== 'motorcycle') {
    return courierDocGroups(vehicle === 'bicycle' ? 'bicycle' : 'motorcycle');
  }
  const all = courierDocGroups('motorcycle').flatMap((group) => group.docs);
  const pick = (kind: string) => all.find((doc) => doc.kind === kind) ?? { kind, ar: DOC_AR[kind] ?? kind, en: kind };
  return [
    { title: 'البطاقة', docs: [pick('national_id_front'), pick('national_id_back')] },
    {
      title: 'الموتوسيكل والتطابق',
      note: 'رقم اللوحة، وصورة اللوحة، ورخصة الموتوسيكل، وأربع صور للعجلة. لو رقم اللوحة في الصورة مش زي المكتوب فوق، ده اللي محتاج وقفة.',
      docs: [
        pick('bike_plate'),
        pick('motorcycle_licence_front'),
        pick('motorcycle_licence_back'),
        pick('bike_front'),
        pick('bike_back'),
        pick('bike_right'),
        pick('bike_left'),
      ],
    },
    { title: 'رخصة القيادة', docs: [pick('driving_licence_front'), pick('driving_licence_back')] },
    { title: 'الصورة الشخصية', docs: [pick('personal_photo')] },
  ];
}

const BIKE_SIDES = new Set(['bike_front', 'bike_back', 'bike_right', 'bike_left']);
const DOC_STATUS_AR: Record<string, string> = {
  pending: 'مستني',
  approved: 'مقبول',
  rejected: 'مرفوض',
  missing: 'ناقص',
};
const STATUS_AR: Record<string, string> = {
  pending: 'مستني قرار',
  approved: 'اتقبل',
  rejected: 'اترفض',
};

/** رقم اللوحة والموديل من صف المندوب. لو العمود لسه مجاش، الشاشة تكمل من غيره. */
async function platesFor(
  rows: OpsCourierApplication[],
): Promise<Record<string, { plate: string | null; model: string | null }>> {
  const ids = rows.map((row) => row.profile_id);
  if (ids.length === 0) return {};
  const read = (columns: string) =>
    supabase.from('couriers').select(columns).in('profile_id', ids);
  let result = await read('profile_id, vehicle_model, plate_number');
  if (result.error) result = await read('profile_id, vehicle_model');
  const out: Record<string, { plate: string | null; model: string | null }> = {};
  for (const row of (result.data ?? []) as unknown as Record<string, unknown>[]) {
    out[row.profile_id as string] = {
      plate: (row.plate_number as string) ?? null,
      model: (row.vehicle_model as string) ?? null,
    };
  }
  return out;
}

function when(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
}

export default function AdminCourierApplications() {
  const [rows, setRows] = useState<OpsCourierApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // رسالة القرار بتظهر جنب الزرار اللي اتضغط، مش فوق الصفحة. الصفحة دي طويلة
  // (١٢ مستند لكل طلب)، والرسالة اللي بتطلع في أولها محدش بيشوفها — فالزرار
  // بيبان كأنه ما استجابش خالص.
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  // رقم اللوحة اللي المندوب كتبه، جنب صورته — عشان المراجع يقارن مش يفتكر.
  const [plates, setPlates] = useState<Record<string, { plate: string | null; model: string | null }>>({});
  // المستندات اللي ليها صف ومفيش لها ملف في التخزين، لكل متقدم.
  const [missing, setMissing] = useState<Record<string, Set<string>>>({});

  const load = useCallback(async () => {
    try {
      setError(null);
      const loaded = await opsCourierApplications();
      setRows(loaded);
      setPlates(await platesFor(loaded));
      const map: Record<string, Set<string>> = {};
      await Promise.all(
        loaded.map(async (row) => {
          const paths = (row.documents ?? []).map((doc) => doc.path);
          map[row.profile_id] = await missingDocuments(paths);
        }),
      );
      setMissing(map);
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل الطلبات'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function decide(row: OpsCourierApplication, approve: boolean) {
    setBusy(row.id);
    setError(null);
    setRowError(null);
    try {
      await opsDecideCourierApplication(row.id, approve, notes[row.id] ?? null);
      await load();
    } catch (e: any) {
      setRowError({ id: row.id, text: readableDbError(e?.message ?? 'القرار ماحصلش') });
    } finally {
      setBusy(null);
    }
  }

  const pending = rows.filter((r) => r.status === 'pending');
  const decided = rows.filter((r) => r.status !== 'pending');

  return (
    <AdminShell
      title="طلبات مناديب"
      subtitle={`${pending.length} مستني قرار · ${decided.length} اتقرر`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="مستني قرار" value={String(pending.length)} tone={pending.length ? 'alert' : 'neutral'} hint="محتاجين مراجعة" />
        <Kpi label="اتقبل" value={String(rows.filter((r) => r.status === 'approved').length)} tone="earned" hint="بقوا مناديب" />
        <Kpi label="اترفض" value={String(rows.filter((r) => r.status === 'rejected').length)} hint="اتقرر رفضهم" />
      </View>

      <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
        عملاء عندهم حساب وطلبوا يشتغلوا مناديب. الموافقة بتحوّل نفس الحساب مندوب وتسيبه عميل زي ما هو.
      </Text>

      {loading ? <Card><Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>بتحممّل الطلبات…</Text></Card> : null}
      {pending.length === 0 && !loading ? <Note>مفيش طلبات مستنية قرار دلوقتي.</Note> : null}

      {pending.map((row) => (
        <Card key={row.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ gap: 1, flexShrink: 1 }}>
              <Text style={{ fontSize: 15.5, fontWeight: '800', color: color.ink }}>{row.full_name ?? 'بدون اسم'}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.faint, writingDirection: 'ltr', textAlign: 'right' }}>{row.phone ?? 'بدون رقم'}</Text>
            </View>
            <Badge label={VEHICLE_AR[row.vehicle_type] ?? row.vehicle_type} tone="chip" />
          </View>
          <Row label="الوسيلة" value={VEHICLE_AR[row.vehicle_type] ?? row.vehicle_type} />
          <Row label="المنطقة" value={row.area ?? '—'} />
          <Row label="اتبعت" value={when(row.submitted_at)} />
          <Row label="الرقم متأكد" value={row.number_confirmed ? 'أيوه' : 'لأ'} />
          {row.documents.length === 0 ? (
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted }}>مفيش مستندات مرفوعة.</Text>
          ) : (
            (() => {
              const byKind = new Map(row.documents.map((doc) => [doc.kind, doc]));
              const groups = opsDocGroups(row.vehicle_type);
              const shown = new Set<string>();
              const typed = plates[row.profile_id] ?? { plate: null, model: null };
              const tile = (kind: string, width: string) => {
                const doc = byKind.get(kind);
                shown.add(kind);
                if (!doc) {
                  return (
                    <View key={kind} style={{ width, gap: 4 }}>
                      <Row label={DOC_AR[kind] ?? kind} value="مرفوعش" />
                    </View>
                  );
                }
                return (
                  <View key={kind} style={{ width, gap: 6 }}>
                    <Row label={DOC_AR[kind] ?? kind} value={DOC_STATUS_AR[doc.status] ?? doc.status} />
                    {kind === 'bike_plate' ? (
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.ink }}>
                        {`الرقم المكتوب: ${typed.plate ?? 'مش مكتوب'}`}
                      </Text>
                    ) : null}
                    {/* الصورة نفسها تحت اسم المستند: المراجع بيقرر على صورة، مش
                        على سطر مكتوب فيه «مستني المراجعة». */}
                    {doc.path && doc.status !== 'declined' ? (
                      <DocImage path={doc.path} label={DOC_AR[kind] ?? kind} height={150} missing={missing[row.profile_id]?.has(doc.path ?? '')} />
                    ) : null}
                  </View>
                );
              };
              return (
                <View style={{ gap: 10 }}>
                  {groups.map((group) => (
                    <View key={group.title} style={{ gap: 6 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '800', color: color.ink }}>{group.title}</Text>
                      {group.title === 'الموتوسيكل والتطابق' ? (
                        <>
                          <Row label="نوع الموتوسيكل" value={typed.model ?? '—'} />
                          <Row label="رقم اللوحة (مكتوب)" value={typed.plate ?? 'مش مكتوب'} />
                        </>
                      ) : null}
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                        {group.docs.map((doc) =>
                          tile(doc.kind, group.docs.length === 1 || !BIKE_SIDES.has(doc.kind) ? '100%' : '47%'),
                        )}
                      </View>
                    </View>
                  ))}
                  {row.documents.filter((doc) => !shown.has(doc.kind)).map((doc) => (
                    <View key={doc.kind} style={{ gap: 6 }}>
                      <Row label={DOC_AR[doc.kind] ?? doc.kind} value={DOC_STATUS_AR[doc.status] ?? doc.status} />
                      {doc.path && doc.status !== 'declined' ? (
                        <DocImage path={doc.path} label={DOC_AR[doc.kind] ?? doc.kind} height={150} missing={missing[row.profile_id]?.has(doc.path ?? '')} />
                      ) : null}
                    </View>
                  ))}
                </View>
              );
            })()
          )}
          {row.documents.some((doc) => doc.status !== 'approved') ? (
            <Note tone="warn">فيه مستند لسه مش مقبول. الموافقة بتقبل الطلب والمستندات كلها مع بعض.</Note>
          ) : null}
          <Field
            label="سبب الرفض (لو هترفض)"
            value={notes[row.id] ?? ''}
            onChangeText={(value) => setNotes((prev) => ({ ...prev, [row.id]: value }))}
            placeholder="مثال: رخصة القيادة مش واضحة"
          />
          {/* المتقدم هو اللي بيقرا السطر ده. */}
          <P muted style={{ fontSize: 13 }}>المتقدم هو اللي هيقرا السطر ده، فاكتبه كأنك بتكلمه.</P>
          {(missing[row.profile_id]?.size ?? 0) > 0 ? (
            <Note tone="danger">
              فيه {(missing[row.profile_id]?.size ?? 0)} مستند ملفه مش موجود في التخزين. مش هينفع توافق على ورق مش شايفه —
              اطلب من المتقدم يرفعه تاني، أو ارفض بسبب واضح.
            </Note>
          ) : null}
          {rowError?.id === row.id ? <Note tone="danger">{rowError.text}</Note> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn
              label="وافق"
              kind="ok"
              busy={busy === row.id}
              onPress={() => {
                if ((missing[row.profile_id]?.size ?? 0) > 0) {
                  setRowError({ id: row.id, text: 'فيه مستند ملفه مش موجود. ما ينفعش توافق على مستند مش شايفه.' });
                  return;
                }
                decide(row, true);
              }}
            />
            <Btn label="ارفض" kind="danger" busy={busy === row.id} onPress={() => decide(row, false)} />
          </View>
        </Card>
      ))}

      {decided.length > 0 ? <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink, marginTop: 4 }}>طلبات اتقررت</Text> : null}
      {decided.map((row) => (
        <Card key={row.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>{row.full_name ?? 'بدون اسم'}</Text>
            <Badge label={STATUS_AR[row.status] ?? row.status} tone={row.status === 'approved' ? 'ok' : 'danger'} />
          </View>
          <Row label="الوسيلة" value={VEHICLE_AR[row.vehicle_type] ?? row.vehicle_type} />
          <Row label="المنطقة" value={row.area ?? '—'} />
          <Row label="القرار" value={when(row.decided_at)} />
          {row.note ? <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted }}>الملاحظة: {row.note}</Text> : null}
        </Card>
      ))}
    </AdminShell>
  );
}
