import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { DocImage } from './DocImage';
import { Badge, Btn, Divider, Field, Note, P } from './ui';
import { useI18n } from '../lib/i18n';
import { readableDbError } from '../lib/messages';
import { opsSetDocumentReview } from '../lib/ops';
import { missingDocuments } from '../lib/documents';
import { ConfirmAction } from './ConfirmAction';
import { courierDocGroups, docLabel } from '../lib/review';

export type OpsDoc = {
  id: string;
  kind: string;
  status: string;
  path: string | null;
  note: string | null;
};

/**
 * One line per document the account has to send, each with its own verdict.
 * Ops approves or rejects a single document and the person reads that exact
 * decision on their own screen; nothing here is a verdict on the account.
 */
/** ترتيب المراجعة للموتوسيكل: الرخصة اللي عليها رقم اللوحة جنب صور العجلة،
 *  عشان المطابقة تتعمل في مكان واحد بدل ما تتلفّت بين أقسام. */
function reviewGroups(vehicle: string | null | undefined, kinds: string[]): { title: string | null; kinds: string[] }[] {
  const known = new Set(kinds);
  const pick = (...list: string[]) => list.filter((kind) => known.has(kind));
  if (vehicle !== 'motorcycle') {
    const rest = kinds.filter((kind) => !['national_id_front', 'national_id_back', 'personal_photo'].includes(kind));
    return [
      { title: 'البطاقة', kinds: pick('national_id_front', 'national_id_back') },
      { title: null, kinds: rest },
      { title: 'الصورة الشخصية', kinds: pick('personal_photo') },
    ].filter((group) => group.kinds.length > 0);
  }
  const used = new Set([
    'national_id_front', 'national_id_back', 'personal_photo', 'bike_plate',
    'motorcycle_licence_front', 'motorcycle_licence_back',
    'bike_front', 'bike_back', 'bike_right', 'bike_left',
    'driving_licence_front', 'driving_licence_back',
  ]);
  const rest = kinds.filter((kind) => !used.has(kind));
  return [
    { title: 'البطاقة', kinds: pick('national_id_front', 'national_id_back') },
    {
      title: 'الموتوسيكل والتطابق',
      kinds: pick('bike_plate', 'motorcycle_licence_front', 'motorcycle_licence_back', 'bike_front', 'bike_back', 'bike_right', 'bike_left'),
    },
    { title: 'رخصة القيادة', kinds: pick('driving_licence_front', 'driving_licence_back') },
    { title: 'الصورة الشخصية', kinds: pick('personal_photo') },
    { title: null, kinds: rest },
  ].filter((group) => group.kinds.length > 0);
}

export function ReviewDocs({
  docs,
  required,
  labels,
  vehicle,
  plate,
  onChanged,
}: {
  docs: OpsDoc[];
  required: string[];
  labels: Record<string, string>;
  vehicle?: string | null;
  /** الرقم اللي المندوب كتبه، بيتعرض فوق صورة اللوحة عشان المقارنة تبقى
   *  على نفس الشاشة بدل ما المراجع يفتكر الرقم بين سكرولين. */
  plate?: string | null;
  onChanged: () => void;
}) {
  const { t, text, ar, row: dirRow } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // المسارات اللي ليها صف ومفيش لها ملف: المراجع مش المفروض يقرر عليها.
  const [missingPaths, setMissingPaths] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    const paths = docs.map((doc) => doc.path);
    if (paths.length === 0) {
      setMissingPaths(new Set());
      return () => { alive = false; };
    }
    missingDocuments(paths).then((set) => { if (alive) setMissingPaths(set); });
    return () => { alive = false; };
  }, [docs]);

  // الاسم من القايمة المشتركة، ومنها الأصناف القديمة. القاموس المحلي كان
  // بينوّر «motorcycle_licence» بالحروف اللاتيني على شاشة المراجع.
  const name = (kind: string) => labels[kind] ?? docLabel(kind, ar);
  const byKind = new Map(docs.map((doc) => [doc.kind, doc]));
  const kinds = [...new Set([...required, ...docs.map((doc) => doc.kind)])];

  /** المستندات اللي لسه محتاجة قرار — اللي «اقبل الكل» بيمشي عليها. */
  const pendingDocs = docs.filter(
    (doc) => doc.status !== 'approved' && doc.path && doc.path !== 'declined',
  );
  // «معنديش» مش مستند مستني قرار، بس لازم يتقال في وش المراجع وقت القبول
  // الجماعي: صاحب الحساب شغال من غير الرخصة دي، وده قرار إنسان.
  const declinedDocs = docs.filter(
    (doc) => doc.path === 'declined' || (doc as { status?: string }).status === 'declined',
  );

  /**
   * قبول الكل: المراجع اللي عنده ١٢ مستند كان بيدوس ٢٤ دوسة، وده بيخليه
   * يقبل من غير ما يقرا — وده أسوأ من أي تأكيد. قرار واحد للعدد كله،
   * والتأكيد بيسممّي العدد، والمستند الواحد لسه له تأكيده.
   */
  async function acceptAll() {
    if (pendingDocs.length === 0) return;
    setBusy('all');
    setError(null);
    setDone(null);
    // يا الكل يا الشاشة تقول الحقيقة: قبل كده أول مستند بيفشل كان بيوقف
    // اللفة، والزر يقول «تم» على ٤ من ١٢. المراجع على عجلة كان بيمشي.
    let approved = 0;
    const failed: string[] = [];
    for (const doc of pendingDocs) {
      try {
        await opsSetDocumentReview(doc.id, 'approved', null);
        approved += 1;
      } catch (caught) {
        failed.push(`${name(doc.kind)}: ${readableDbError((caught as Error).message)}`);
      }
    }
    if (failed.length === 0) {
      setDone(t('docApproveDone'));
    } else {
      setError(
        `اتقبل ${approved} من ${pendingDocs.length} — الباقي ما اتقبلش. ${failed.slice(0, 3).join(' · ')} جرّب تاني.`,
      );
    }
    onChanged();
    setBusy(null);
  }

  async function setVerdict(docId: string, status: 'approved' | 'rejected', note: string | null) {
    setBusy(`${docId}:${status}`);
    setError(null);
    setDone(null);
    try {
      await opsSetDocumentReview(docId, status, note);
      setRejecting(null);
      setReason('');
      setDone(status === 'approved' ? t('docApproveDone') : t('docRejectDone'));
      onChanged();
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Divider />
      <P muted style={text}>
        {t('docsRequiredTitle')}
      </P>
      {error ? <Note tone="danger">{error}</Note> : null}
      {done ? <Note tone="ok">{done}</Note> : null}
      {pendingDocs.length > 1 ? (
        <ConfirmAction
          trigger={`اقبل كل المستندات (${pendingDocs.length})`}
          title={`هتقبل ${pendingDocs.length} مستند؟`}
          warning={
            declinedDocs.length
              ? `فيه ${declinedDocs.length} ${declinedDocs.length === 1 ? 'مستند' : 'مستندات'} صاحب الحساب قال إنه مش معاه (${declinedDocs
                  .map((doc) => name(doc.kind))
                  .join(' · ')}). متأكد إنك موافق؟ ده قرار إنسان مش ضغطة زر جماعية.`
              : 'بعد القبول، اللي قدامك رفض بس، والرفض مش رجوع عن القبول.'
          }
          confirmLabel={`اقبل ${pendingDocs.length}`}
          kind="ok"
          modal
          busy={busy === 'all'}
          onConfirm={acceptAll}
        />
      ) : null}
      {reviewGroups(vehicle, kinds).map((group) => (
        <View key={group.title ?? 'rest'} style={{ gap: 8 }}>
          {group.title ? <P style={[text, { fontWeight: '800', marginTop: 6 }]}>{group.title}</P> : null}
          {group.kinds.map((kind) => {
        const doc = byKind.get(kind);
        if (!doc) {
          return (
            <View key={kind} style={[dirRow, { alignItems: 'center', gap: 8 }]}>
              <View style={{ flex: 1 }}>
                <P style={text}>{name(kind)}</P>
              </View>
              <Badge label={t('itemMissing')} tone="muted" />
            </View>
          );
        }
        const declined = doc.path === 'declined' || (doc as { status?: string }).status === 'declined';
        const badge =
          declined
            ? { label: t('docDeclined'), tone: 'chip' as const }
            : doc.status === 'approved'
            ? { label: t('itemApproved'), tone: 'ok' as const }
            : doc.status === 'rejected'
              ? { label: t('itemRejected'), tone: 'danger' as const }
              : { label: t('itemWaiting'), tone: 'warn' as const };
        return (
          <View key={kind} style={{ gap: 6 }}>
            <View style={[dirRow, { alignItems: 'center', gap: 8 }]}>
              <View style={{ flex: 1 }}>
                <P style={text}>{name(kind)}</P>
              </View>
              {declined ? <Badge label={t('docDeclined')} tone="muted" /> : null}
              <Badge label={badge.label} tone={badge.tone} />
            </View>
            {kind === 'bike_plate' ? (
              <P style={[text, { fontWeight: '700' }]}>{`رقم اللوحة: ${plate ?? 'مش مكتوب'}`}</P>
            ) : null}
            {/* الصورة نفسها، مش اسم ملف. دي الحاجة اللي المراجع بيقرر عليها. */}
            {!declined && doc.path ? (
              <DocImage
                path={doc.path}
                label={name(kind)}
                height={doc.kind === 'shopfront' ? 260 : 190}
                missing={missingPaths.has(doc.path)}
              />
            ) : null}
            {doc.note ? (
              <P muted style={text}>
                {t('itemReason', { text: doc.note })}
              </P>
            ) : null}
            {!declined && doc.path && missingPaths.has(doc.path) ? (
              // ملف مش موجود: مفيش حاجة تتقبل ولا تترفض. الزرارين بيتشالوا
              // بدل ما المراجع يقبل ورقة مش شايفها.
              <P muted style={text}>{t('docFileMissing')}</P>
            ) : declined ? (
              // «معنديش» قرار مش مستند مستني مراجعة. مفيش ملف يتفتح ومفيش
              // حاجة تتقبل، فالزرارين بيتشالوا خالص عشان محدش يضيّع دوسات
              // على صف مفيهوش ملف.
              <P muted style={text}>{t('docDeclinedHint')}</P>
            ) : (
            <View style={{ gap: 8 }}>
              {/* مستند مقبول مالوش زرار قبول ميت: الشاشة كانت بتعرض قبول
                  رمادي ميت جنب رفض أحمر شغّال، يعني الحي في الإتنين هو اللي
                  بيهدّ. لما يتقبل، القبول بيتشال والرفض يبقى لينك هادي. */}
              {/* الصف بقى عمود: اللوحة والزرار اللي تحتها كل واحد بياخد العرض
                  كامل وطوله على قد محتواه. `flex: 1` جوه عمود طوله تلقائي
                  بيدي ارتفاع صفر، فالزرار كان بيرسم فوق اللوحة ويغطي التحذير. */}
              {doc.status === 'approved' ? null : (
                <View style={{ width: '100%' }}>
                  <ConfirmAction
                    trigger={t('docApproveBtn')}
                    title={`اقبل «${name(kind)}»؟`}
                    warning="بعد القبول، اللي قدامك رفض بس، والرفض مش رجوع عن القبول."
                    confirmLabel="اقبل المستند"
                    kind="ok"
                    modal
                    busy={busy === `${doc.id}:approved`}
                    onConfirm={async () => { await setVerdict(doc.id, 'approved', null); }}
                  />
                </View>
              )}
              {doc.status === 'approved' ? (
                // زر بإطار أحمر ونص أحمر: الكلمة العريانة كانت بتقرا كرسالة
                // خطأ مش كحاجة تتضغط.
                <Btn
                  small
                  kind="danger"
                  label={t('docRejectBtn')}
                  busy={busy === `${doc.id}:rejected`}
                  onPress={() => {
                    setDone(null);
                    setRejecting(rejecting === doc.id ? null : doc.id);
                    setReason(doc.note ?? '');
                  }}
                />
              ) : (
                <View style={{ width: '100%' }}>
                  <Btn
                    small
                    kind="danger"
                    label={t('docRejectBtn')}
                    busy={busy === `${doc.id}:rejected`}
                    onPress={() => {
                      setDone(null);
                      setRejecting(rejecting === doc.id ? null : doc.id);
                      setReason(doc.note ?? '');
                    }}
                  />
                </View>
              )}
            </View>
            )}
            {!declined && rejecting === doc.id ? (
              <View style={{ gap: 8 }}>
                <Field
                  label={t('docRejectWhy')}
                  value={reason}
                  onChangeText={setReason}
                  placeholder={t('docRejectWhyHint')}
                />
                {/* صاحب المحل هو اللي بيقرا السطر ده على شاشة مستنداته، لوحده
                    من غير أي شرح تاني. */}
                <P muted style={text}>صاحب المحل هو اللي هيقرا السطر ده، لوحده. اكتبه كأنك بتكلمه.</P>
                <Btn
                  small
                  kind="danger"
                  label={t('docRejectConfirm')}
                  disabled={reason.trim().length === 0}
                  busy={busy === `${doc.id}:rejected`}
                  onPress={() => setVerdict(doc.id, 'rejected', reason.trim())}
                />
              </View>
            ) : null}
          </View>
        );
          })}
        </View>
      ))}
    </View>
  );
}
