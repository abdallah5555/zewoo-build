import { pickImage } from '../lib/pickImage';
import { color } from '../design/tokens';
import { useState } from 'react';
import { Image, Platform, Pressable, View } from 'react-native';

import { Badge, Btn, Card, Divider, Field, H2, Note, P, Tap } from './ui';
import { useI18n } from '../lib/i18n';
import {
  HEALTH_DOC,
  type HealthState,
  SHOP_CATEGORIES,
  SHOP_DOCS,
  SHOP_OPTIONAL_DOCS,
  type DocRow,
  courierDocGroups,
  docLabel,
  docRow,
  VEHICLES,
  courierDocs,
  declineDocument,
  requiredDocs,
  reviewCounts,
  uploadDocument,
  type ReviewState,
} from '../lib/review';
import { readableDbError } from '../lib/messages';

/**
 * What the review found, item by item. Nothing here is a general sentence: every
 * required document is on its own line with the verdict ops gave it, the reason
 * it was refused, and what to do next.
 */
export function ReviewStatus({
  state,
  role,
  vehicle,
  homeKitchen,
}: {
  state: ReviewState | null;
  role: 'shop' | 'courier';
  homeKitchen?: boolean;
  vehicle?: string;
}) {
  const { t, text, ar, row: dirRow } = useI18n();
  if (!state) return null;

  const counts = reviewCounts(state);
  const docs = requiredDocs(role, vehicle);
  // على شاشة صاحبة المطبخ، «بطاقة صاحب المحل» هي بطاقتها هي.
  const label = (kind: string) =>
    homeKitchen && kind === 'owner_id' ? (ar ? 'بطاقتك' : 'Your ID') : docLabel(kind, ar);

  // An account can be approved as a whole while documents are still missing
  // from the file. Saying "complete" next to five "not sent" rows would be a
  // lie on the same screen, so the headline states both facts.
  const approvedButMissing = state.status === 'approved' && counts.missing > 0;

  const headline =
    counts.rejected > 0
      ? t('reviewHeadlineRejected', { n: counts.rejected })
      : approvedButMissing
        ? t('reviewHeadlineApprovedMissing', { n: counts.missing })
        : state.status === 'approved'
          ? t('reviewHeadlineApproved')
          : counts.missing > 0
            ? t('reviewHeadlineMissing', { n: counts.missing })
            : t('reviewHeadlineWaiting', { n: counts.waiting });

  return (
    <Card>
      <H2 style={text}>{headline}</H2>
      {state.note ? <Note tone="danger">{t('reviewNote', { text: state.note })}</Note> : null}
      <P muted style={text}>
        {t('numberStatus')}: {state.number_confirmed ? t('numberConfirmedYes') : t('numberConfirmedNo')}
      </P>
      <Divider />
      <P muted style={text}>{t('reviewItemsTitle')}</P>
      {(state.items ?? []).map((item) => {
        // An account approved as a whole covers the items that were never
        // looked at one by one; the row says so instead of pretending.
        // الحالة اللي في الداتا هي اللي بتتعرض. قبل كده أي مستند `pending`
        // على حساب متوافق عليه كان بيتكتب جنبه «مقبول» — يعني QA رفع ١٢
        // مستند وشافهم مقبولين فورًا، والمراجعة بقت بلا معنى على الشاشة.
        const shown = item.declined ? 'declined' : item.status;
        const badge =
          shown === 'declined'
            ? { label: t('docDeclined'), tone: 'chip' as const }
            : shown === 'approved'
              ? { label: t('itemApproved'), tone: 'ok' as const }
              : shown === 'rejected'
                ? { label: t('itemRejected'), tone: 'danger' as const }
                : shown === 'pending'
                  ? { label: t('itemWaiting'), tone: 'warn' as const }
                  : { label: t('itemMissing'), tone: 'chip' as const };
        const action =
          shown === 'declined'
            ? t('itemActionDeclined')
            : shown === 'rejected'
              ? t('itemActionRejected')
              : shown === 'missing'
                ? state.status === 'approved'
                  ? t('itemActionMissingOptional')
                  : t('itemActionMissing')
                : shown === 'pending'
                  ? t('itemActionWaiting')
                  : null;
        return (
          <View key={item.kind} style={{ gap: 4 }}>
            <View style={[dirRow, { alignItems: 'center', gap: 8 }]}>
              <View style={{ flex: 1 }}>
                <P style={text}>{label(item.kind)}</P>
              </View>
              <Badge label={badge.label} tone={badge.tone} />
            </View>
            {(item.declined || shown === 'declined') && shown !== 'approved' ? (
              <>
                {/* «معنديش» في البادج كفاية؛ السطر ده كان بيكرر نفس المعنى
                    فالصف كان بيقرا كأن التطبيق موافق على الرفض. */}
                {false ? <P muted style={text}>{t('itemDeclined')}</P> : null}
                {/* «معنديش» على مستند مطلوب مش قرار بيخلص الحكاية: البوابة
                    بتستناه، فلازم الشاشة تقول له تكلفته بدل ما تسيبه يستنى
                    موافقة عمرها ما هتيجي. */}
                {docs.some((d) => d.kind === item.kind) ? (
                  <Note tone="warn">
                    المستند ده مطلوب، ومش معاك. هيتبعت للمراجعة، والقرار بيرجع لفريقنا — لو لقيته بعدين، ارفعه من هنا في أي وقت.
                  </Note>
                ) : null}
              </>
            ) : null}
            {shown === 'rejected' && item.note ? (
              <P muted style={text}>
                {t('itemReason', { text: item.note })}
              </P>
            ) : null}
            {action ? (
              <P muted style={text}>
                {action}
              </P>
            ) : null}
          </View>
        );
      })}
    </Card>
  );
}

/** One row per required document: pick a photo, it uploads to the private bucket. */
/**
 * كارت الشهادة الصحية لمطبخ البيت: العدّاد قبل المهلة، والحالة بعدها.
 * الإيقاف بيمنع أوردرات جديدة بس — الكارت بيقول ده بالنص عشان ما يبقاش
 * صاحبة المطبخ فاكرة إن صفحتها اتقفلت.
 */
export function HealthCertificateCard({ health }: { health?: HealthState | null }) {
  if (!health?.required) return null;
  const has = health.has_certificate === true;
  const approved = has && health.certificate_status === 'approved';
  if (approved) return null;

  const days = typeof health.days_left === 'number' ? health.days_left : null;
  const expired = health.expired === true;

  // مرفوضة أو «مش معايا»: الإيقاف بيرجع، ولازم ترفع واحدة تانية.
  if (health.refused) {
    return (
      <Card>
        <H2>الشهادة الصحية مرفوضة</H2>
        <Note>
          {health.certificate_status === 'declined'
            ? 'سجلتِ إن مفيش شهادة. مطبخك مش بيستقبل أوردرات جديدة لحد ما ترفعي واحدة.'
            : 'الشهادة اللي رفعتيها ما اتقبلتش. مطبخك مش بيستقبل أوردرات جديدة لحد ما ترفعي واحدة تانية.'}
          {health.certificate_note ? ` سبب الرفض: ${health.certificate_note}` : ''}
          {' '}صفحتك ظاهرة، والأوردرات اللي شغالة عندك مكمّلة. ارفعي صورة أوضح من تحت.
        </Note>
      </Card>
    );
  }

  if (!has && !expired) {
    if (!health.warning || days === null) return null;
    return (
      <Card>
        <H2>الشهادة الصحية: فاضل {days} يوم</H2>
        <Note>
          بعد كده المطبخ ما يستقبلش أوردرات جديدة لحد ما ترفعي الشهادة. صفحتك تفضل ظاهرة وأوردراتك الشغالة تكمّل.
        </Note>
      </Card>
    );
  }

  if (!has && expired) {
    return (
      <Card>
        <H2>الشهادة الصحية مطلوبة</H2>
        <Note>
          انتهت مهلة الشهرين. مطبخك مش بيستقبل أوردرات جديدة لحد ما ترفعي الشهادة من تحت. صفحتك ظاهرة، والأوردرات اللي شغالة عندك مكمّلة عادي.
        </Note>
      </Card>
    );
  }

  return (
    <Card>
      <H2>الشهادة الصحية بتراجع</H2>
      <Note>وصلت ومستنية مراجعة. مطبخك بيستقبل أوردرات عادي لحد ما تتراجع.</Note>
    </Card>
  );
}

export function DocumentList({ role, vehicle, homeKitchen, state, onChanged }: {
  role: 'shop' | 'courier';
  vehicle?: string;
  homeKitchen?: boolean;
  state: ReviewState | null;
  onChanged: () => void;
}) {
  const { t, text, ar } = useI18n();
  // مطبخ بيتي ملهاش واجهة محل من الشارع، فالصورة الاختيارية بتتسمى مطبخ.
  // وبطاقة «صاحب المحل» على شاشتها هي بطاقتها هي، فالاسم بيتغيّر هنا بس.
  const shopDocs = homeKitchen
    ? SHOP_DOCS.map((doc) => (doc.kind === 'owner_id' ? { ...doc, ar: 'بطاقتك', en: 'Your ID' } : doc))
    : SHOP_DOCS;
  // الرخصة مش شرط للقبول، لكن لو صاحب المحل رفعها والمراجعة قال عليها كلمة،
  // لازم يشوفها في الكارت. كانت بتختفي لأنها مش في قايمة المطلوب، فالراجل
  // مش عارف الورقة اللي سلّمها راحلها إيه. بتتعرض ومش بتعدّ في الناقص.
  const permitSent = (state?.documents ?? []).some((row) => row.kind === 'shop_permit');
  const shopDocsShown = permitSent ? [...shopDocs, docRow('shop_permit', ar)] : shopDocs;
  const optionalDocs = homeKitchen
    ? SHOP_OPTIONAL_DOCS.map((doc) =>
        doc.kind === 'shopfront'
          ? { ...doc, ar: 'صورة من مطبخك (اختياري)', en: 'A photo of your kitchen (optional)', hint: 'لو حبيت، صوّر المطبخ من جوه. مش شرط للقبول.' }
          : doc,
      )
    : SHOP_OPTIONAL_DOCS;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // خطأ لكل خانة لوحدها. قبل كده كان خطأ واحد مشترك: أي محاولة جديدة
  // بتمسحه، وفشل صورة فوق في القايمة كان بيختفي لما المستخدم يجرّب اللي بعدها.
  const [errors, setErrors] = useState<Record<string, string>>({});
  // مطبخ البيت: الشهادة الصحية قسم لوحده، بأعلى القايمة، وبنص بيقول المهلة.
  // مش في قايمة المطلوب بتاعة السيرفر: المهلة (شهرين من الموافقة) هي اللي بتحكم.
  const healthSection = {
    title: 'الشهادة الصحية',
    note: 'لو معاكِ شهادة صحية ارفعيها من هنا. لو لسه، معاكِ شهرين من قبول الحساب تجيبيها؛ بعدهم المطبخ ما يستقبلش أوردرات جديدة لحد ما تترفع. صفحتك وأوردراتك الشغالة ما بيتأثروش.',
    docs: [HEALTH_DOC],
  } as { title: string; note?: string; docs: DocRow[] };

  const sections =
    role === 'courier'
      ? courierDocGroups(vehicle ?? 'motorcycle')
      : [
          ...(homeKitchen ? [healthSection] : []),
          { title: t('documentsTitle'), docs: shopDocsShown } as { title: string; note?: string; docs: DocRow[] },
          // الاختياري قسم لوحده: بيترفع ومابيتعدّش في الناقص، عشان صورة
          // اختيارية ما تبانش كأنها ناقصة.
          { title: t('optionalDocsTitle'), note: t('optionalDocsNote'), docs: optionalDocs } as {
            title: string;
            note?: string;
            docs: DocRow[];
          },
        ];
  // السيرفر لسه بيطلب صنف قديم (صورة واحدة للرخصة)؟ بنعرضه في قسمه لحد ما
  // البوابة تتحدّث، وإلا مندوب جديد مالوش مكان يرفعه منه فمش هيعرف يقدّم.
  const groupKinds = new Set(sections.flatMap((section) => section.docs.map((doc) => doc.kind)));
  const extras = (state?.items ?? [])
    .map((item) => item.kind)
    .filter((kind) => !groupKinds.has(kind))
    .map((kind) => docRow(kind, ar));
  const licenceSection = sections.find((section) => section.title === 'الرخص');
  const sectionsAll =
    extras.length === 0
      ? sections
      : licenceSection
        ? sections.map((section) =>
            section === licenceSection ? { ...section, docs: [...section.docs, ...extras] } : section,
          )
        : [...sections, { title: t('documentsTitle'), docs: extras }];
  const docs = sectionsAll.flatMap((section) => section.docs);
  // الاختياري مابيدخلش لا في العدّ ولا في البوابة.
  const optionalKinds = new Set([
    ...SHOP_OPTIONAL_DOCS.map((doc) => doc.kind),
    'shop_permit',
    // الشهادة الصحية مهلة، مش مستند ناقص من أول يوم.
    'health_certificate',
    // المحل: مفيش مستند إجباري (0245). البطاقة اختيارية وبتدّي شارة توثيق بس.
    // القايمة هنا كانت لسه بتحسبها «ناقصك 1 من 1» بينما العدّاد فوق بيقرا من
    // السيرفر اللي بيرجّع صفر — رقمين متناقضين على نفس الشاشة، والقايمة كانت
    // هي اللي بتمنع. دلوقتي الاتنين بيقروا من نفس القاعدة.
    ...(role === 'shop' ? SHOP_DOCS.map((doc) => doc.kind) : []),
  ]);
  // نفس قايمة المطلوب اللي السيرفر بيستخدمها — مصدر واحد للحقيقة.
  const requiredKinds = docs.map((d) => d.kind);

  const clearError = (kind: string) =>
    setErrors((prev) => {
      if (!(kind in prev)) return prev;
      const next = { ...prev };
      delete next[kind];
      return next;
    });
  const failError = (kind: string, caught: unknown) =>
    setErrors((prev) => ({ ...prev, [kind]: readableDbError((caught as Error)?.message) }));

  async function pick(kind: string) {
    // بنفتح المنتقي قبل أي حاجة تانية، زي زرار اللوجو بالظبط: المتصفح بيفتح
    // نافذة الملفات من نفس الدوسة، وأي شغل قبلها (state update) بيخلي الدوسة
    // تخلص قبل ما النافذة تتفتح فمفيش حاجة بتحصل. ده الفرق الوحيد بين
    // المسارين، وده اللي جربناه.
    const picking = pickImage({ quality: 0.7 });
    setBusy(kind);
    clearError(kind);
    try {
      const picked = await picking;
      if (!picked) return;
      await uploadDocument(kind, picked.uri, picked.mimeType, picked.file);
      onChanged();
    } catch (caught) {
      failError(kind, caught);
    } finally {
      setBusy(null);
    }
  }

  /**
   * رفع من <input type="file"> حقيقي على الويب: الملف بييجي جاهز من المتصفح،
   * فمفيش حاجة نستنى منها نافذة تفتح.
   */
  async function pickFile(kind: string, file: File) {
    setBusy(kind);
    clearError(kind);
    try {
      await uploadDocument(kind, URL.createObjectURL(file), file.type || null, file);
      onChanged();
    } catch (caught) {
      failError(kind, caught);
    } finally {
      setBusy(null);
    }
  }

  async function decline(kind: string) {
    setBusy(kind);
    clearError(kind);
    try {
      await declineDocument(kind);
      onChanged();
    } catch (caught) {
      failError(kind, caught);
    } finally {
      setBusy(null);
    }
  }

  const sentOf = (kind: string) => (state?.documents ?? []).find((row) => row.kind === kind);
  const isLeft = (kind: string) => {
    const row = sentOf(kind);
    return !row || row.status === 'rejected' || row.status === 'declined';
  };
  const requiredDocs = docs.filter((doc) => !optionalKinds.has(doc.kind));
  const leftTotal = requiredDocs.filter((doc) => isLeft(doc.kind)).length;

  return (
    <Card>
      <H2 style={text}>{role === 'shop' ? 'مستنداتك (اختيارية)' : t('documentsTitle')}</H2>
      <P muted style={text}>
        {role === 'shop'
          ? 'مش شرط عشان محلك ينشر. لو رفعت بطاقتك ووافقت عليها الإدارة، بتاخد شارة «موثّق» على صفحتك وجنب اسمك في البحث.'
          : t('documentsBody')}
      </P>
      {error ? <Note tone="danger">{error}</Note> : null}
      {role !== 'shop' ? (
        <P muted style={text}>أقصى حجم للصورة ١٠ ميجا. لو أكبر من كده، صوّرها تاني بجودة أقل.</P>
      ) : null}
      {leftTotal > 0 ? (
        <Note tone="warn">{t('docsRemainingTotal', { n: leftTotal, total: requiredDocs.length })}</Note>
      ) : null}
      {sectionsAll.map((section) => {
        const leftInSection = section.docs.filter((doc) => !optionalKinds.has(doc.kind) && isLeft(doc.kind)).length;
        return (
        <View key={section.title} style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {/* عنوان القسم مش بيتكرر لو هو نفسه عنوان الكارت: «مستنداتك»
                مرتين ورا بعض بتقرا كأن الشاشة بتهته. */}
            {section.title === t('documentsTitle') ? (
              <View style={{ flex: 1 }} />
            ) : (
              <P style={[text, { flex: 1, fontWeight: '800', marginTop: 6 }]}>{section.title}</P>
            )}
            {leftInSection > 0 ? <Badge label={t('docsGroupRemaining', { n: leftInSection })} tone="muted" /> : null}
          </View>
          {section.note ? <P muted style={text}>{section.note}</P> : null}
          {section.docs.map((doc) => {
        const sent = (state?.documents ?? []).find((row) => row.kind === doc.kind);
        const declined = sent?.status === 'declined';
        return (
          <View key={doc.kind} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {/* الصف كله بيفتح المنتقي، مش الزرار الصغير بس: اللي بيدوس
                  على اسم المستند أو على «مش مرفوع» ما بيلاقيش حاجة بتحصل،
                  فيحسب الرفع ميت وهو شغّال. */}
              <Tap onPress={() => pick(doc.kind)} style={{ flex: 1 }}>
                <View style={{ flex: 1 }}>
                  <P style={text}>{ar ? doc.ar : doc.en}</P>
                  {doc.hint ? <P muted style={text}>{doc.hint}</P> : null}
                </View>
              </Tap>
              {/* مستند مالوش صف خالص مالوش بادج. البادج الأحمر محجوز لمستند
                  موجود وحد رفضه، لأن «مرفوض» على حاجة عمرها ما اترفعت
                  بتقرا كأنه هو اللي اترفض. */}
              {declined ? (
                // «معنديش» حالة مسجّلة، مش خانة فاضية: ليها لون واسم،
                // والزرار اللي تحتها بيرجّعها لو غيّر رأيه.
                <Badge label={t('docDeclinedSaved')} tone="warn" />
              ) : sent ? (
                <Badge
                  label={
                    sent.status === 'approved'
                      ? t('docApproved')
                      : sent.status === 'rejected'
                        ? t('itemRejected')
                        : t('docSent')
                  }
                  tone={sent.status === 'approved' ? 'ok' : sent.status === 'rejected' ? 'danger' : 'warn'}
                />
              ) : null}
            </View>
            {errors[doc.kind] ? <Note tone="danger">{errors[doc.kind]}</Note> : null}
            {sent?.status === 'rejected' ? (
              <P muted style={text}>
                {t('itemActionRejected')}
                {sent.note ? ` · ${t('itemReason', { text: sent.note })}` : ''}
              </P>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                {/* على الويب المنتقي بيتفتح من <input type="file"> حقيقي متراكب
                    على الزرار، مش من نداء input.click() جوه الهاندلر. السبب:
                    كروم بيفتح نافذة الملفات من لمسة على عنصر input، ومش
                    دايمًا من click برمجي جوه دوسة، وكان ده اللي بيخلي
                    المستند يبان ميت والتاني (اللوجو/صور الأصناف) شغّال. */}
                {Platform.OS === 'web' ? (
                  <View style={{ position: 'relative' }}>
                    <Btn small kind={declined ? 'primary' : 'ghost'} label={declined ? t('docUndoDecline') : sent ? t('docReplace') : t('docUpload')} busy={busy === doc.kind} onPress={() => {}} />
                    <input
                      type="file"
                      accept="image/*"
                      aria-label={declined ? t('docUndoDecline') : sent ? t('docReplace') : t('docUpload')}
                      disabled={busy === doc.kind}
                      onChange={(event) => {
                        const file = event.currentTarget.files && event.currentTarget.files[0];
                        event.currentTarget.value = '';
                        if (file) void pickFile(doc.kind, file);
                      }}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: '100%',
                        opacity: 0,
                        cursor: 'pointer',
                      }}
                    />
                  </View>
                ) : (
                  <Btn small kind={declined ? 'primary' : 'ghost'} label={declined ? t('docUndoDecline') : sent ? t('docReplace') : t('docUpload')} busy={busy === doc.kind} onPress={() => pick(doc.kind)} />
                )}
              </View>
              {doc.licence && !declined ? (
                <View style={{ flex: 1 }}>
                  <Btn small kind="ghost" label={t('noLicence')} busy={busy === doc.kind} onPress={() => decline(doc.kind)} />
                </View>
              ) : null}
            </View>
          </View>
          );
        })}
        </View>
        );
      })}
    </Card>
  );
}

export function VehiclePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { t, text, ar } = useI18n();
  return (
    <Card>
      <H2 style={text}>{t('vehicleTitle')}</H2>
      <P muted style={text}>{t('vehicleBody')}</P>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {VEHICLES.map((vehicle) => {
          const on = value === vehicle.id;
          return (
            <Pressable
              key={vehicle.id}
              onPress={() => onChange(vehicle.id)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: on ? color.primary : color.lineStrong,
                backgroundColor: on ? color.infoSoft : color.white,
              }}>
              <P style={text}>{ar ? vehicle.ar : vehicle.en}</P>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

export function CategoryPicker({
  value,
  onChange,
  otherValue,
  onOtherChange,
  onOtherDone,
}: {
  value: string | null;
  onChange: (id: string) => void;
  otherValue?: string;
  onOtherChange?: (text: string) => void;
  onOtherDone?: () => void;
}) {
  const { t, text, ar } = useI18n();
  return (
    <Card>
      <H2 style={text}>{t('categoryTitle')}</H2>
      <P muted style={text}>{t('categoryBody')}</P>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {SHOP_CATEGORIES.map((category) => {
          const on = value === category.id;
          return (
            <Pressable
              key={category.id}
              onPress={() => onChange(category.id)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: on ? color.primary : color.lineStrong,
                backgroundColor: on ? color.infoSoft : color.white,
              }}>
              <P style={text}>{ar ? category.ar : category.en}</P>
            </Pressable>
          );
        })}
      </View>
      {value === 'other' && onOtherChange ? (
        <Field
          label={t('categoryOther')}
          value={otherValue ?? ''}
          onChangeText={onOtherChange}
          onEndEditing={onOtherDone}
        />
      ) : null}
          {value === 'other' && onOtherChange ? (
        <Field
          label={t('categoryOther')}
          value={otherValue ?? ''}
          onChangeText={onOtherChange}
          onEndEditing={onOtherDone}
        />
      ) : null}
</Card>
  );
}
