import { useCallback, useEffect, useRef, useState } from 'react';
import { BiometricSetting } from '../../src/components/BiometricSetting';
import { CantReachResolver } from '../../src/components/CantReachResolver';
import { VersionFoot } from '../../src/components/VersionFoot';
import { displayAccount } from '../../src/lib/phone';
import {
  StyleSheet,
  View
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { ViewStyle } from 'react-native';

import { AppBar, Badge, Tap, Btn, Card, Divider, Field, H1, H2, Loading, Note, P, Row, Screen } from '../../src/components/ui';
import { useAuth } from '../../src/lib/auth';
import { egp, ORDER_STATUS, orderCode } from '../../src/lib/format';
import { withDeadline } from '../../src/lib/memo';
import { useI18n } from '../../src/lib/i18n';
import { helpReasonLabel } from '../../src/lib/opsLabels';
import { color } from '../../src/design/tokens';
import { Icon } from '../../src/components/Icon';
import { CardHead } from '../../src/components/ops/CardHead';
import { StatChip } from '../../src/components/ops/StatChip';
import { readableDbError } from '../../src/lib/messages';
import { reportHandled } from '../../src/lib/errorReport';
import {
  opsAssign,
  opsBoard,
  opsCancel,
  opsClearHelp,
  opsConfirmNumber,
  opsConfirmNumberByCall,
  opsResolveReset,
  opsResolveResets,
  opsReviewQueue,
  opsWaitingOnShops,
  opsSetReview,
  opsReimburseCancelled,
  opsNeedsSettlement,
  opsHealthCertificates,
  opsOpenLedgerRows,
  opsHelpReasons,
  opsSettleLedgerRow,
  LEDGER_KIND_AR,
  SETTLE_HOW_AR,
  type SettleHow,
  type HealthRow,
  type OpenLedgerRow,
  opsSettlementRows,
  opsForceCancel,
  opsRequestDocument,
  opsSetShopOpen,
  opsUnverifiedNumbers,
  type UnverifiedNumberRow,
  type OpsBoard,
  type OpsReview,
  type NeedsSettlement,
  type SettlementRow,
} from '../../src/lib/ops';
import { opsCouriers } from '../../src/lib/opsAdmin';
import { SHOP_CATEGORIES, SHOP_DOCS, VEHICLES, approveBlockers, courierDocs, requiredDocs } from '../../src/lib/review';
import { COURIER_REVIEW_REJECT_REASONS, SHOP_REVIEW_REJECT_REASONS } from '../../src/lib/orders';
import { ReviewDocs, type OpsDoc } from '../../src/components/ReviewDocs';
import { ConfirmAction } from '../../src/components/ConfirmAction';
import { OpsDeletions } from '../../src/components/OpsDeletions';
import { opsDeletionQueue, type OpsDeletion } from '../../src/lib/account';
import { supabase } from '../../src/lib/supabase';
import { Text } from '../../src/components/Text';
import * as Linking from 'expo-linking';

/** «٣ من ٣ صور» مش «٣ من ٣ صورة»: العربي بيجمع من ٣ لـ ١٠. */
function photosWord(n: number): string {
  if (n === 1) return 'صورة';
  if (n === 2) return 'صورتين';
  if (n >= 3 && n <= 10) return 'صور';
  return 'صورة';
}

/**
 * الكاش المفتوح لكل أوردر من صفوف دفتر الكاش اللي اللوحة بتحمّلها أصلًا.
 *
 * «كاش في إيد المندوب» = اللي قبضه من العميل (أو من رسوم التوصيل) ولسه ما
 * اتسوّاش. «دفع للمحل» = فلوس خرجت من جيبه ولسه مستحق له. الأرقام دي كانت
 * مطلوبة في «محتاج تدخّل»: الأوردر اللي فيه كاش مفتوح مع المندوب ويحتاج
 * تدخّل هو أول حاجة المكتب لازم يشوفها، مش أوردر بأرقام صفر.
 */
function openCashByOrder(
  rows: OpenLedgerRow[],
): Record<string, { collected: number; paidShop: number; owed: number }> {
  const map: Record<string, { collected: number; paidShop: number; owed: number }> = {};
  for (const row of rows) {
    if (!row.order_id) continue;
    const slot = (map[row.order_id] ??= { collected: 0, paidShop: 0, owed: 0 });
    if (row.kind === 'courier_collected_customer' || row.kind === 'courier_collected_delivery') {
      slot.collected += row.amount_cents;
    } else if (row.kind === 'courier_paid_shop') {
      slot.paidShop += row.amount_cents;
    } else if (row.kind === 'courier_delivery_earning') {
      slot.owed += row.amount_cents;
    }
  }
  return map;
}

/** سطر فلوس الأوردر: بيقول مين معاه كام، وبيختفي لو مفيش كاش مفتوح. */
function cashLine(cash: { collected: number; paidShop: number; owed: number } | undefined): string | null {
  if (!cash) return null;
  const parts: string[] = [];
  if (cash.collected > 0) parts.push(`كاش في إيد المندوب ${egp(cash.collected)}`);
  if (cash.paidShop > 0) parts.push(`المندوب دفع للمحل ${egp(cash.paidShop)}`);
  if (cash.owed > 0) parts.push(`أجر مستحق للمندوب ${egp(cash.owed)}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

export default function OpsScreen() {
  const { session, signOut } = useAuth();
  const { t, text, row: dirRow, ar, status } = useI18n();

  /** The category code means nothing to a person; show the word. */
  const categoryText = (id: string | null) => {
    const found = SHOP_CATEGORIES.find((item) => item.id === id);
    return found ? (ar ? found.ar : found.en) : (id ?? '—');
  };

  /** A confirmed number says how it was proven, and who did it by hand. */
  const provenText = (row: { number_proven_by?: string | null; confirmed_by_name?: string | null }) =>
    row.number_proven_by === 'whatsapp_code'
      ? t('numberProvenWhatsapp')
      : row.number_proven_by === 'ops_call'
        ? t('numberProvenCall', { name: row.confirmed_by_name ?? '—' })
        : t('numberProvenUnknown');
  const [boardRaw, setBoard] = useState<OpsBoard | null>(null);
  // التجريبي مخفي افتراضيًا: اللوحة بتعرض شغل حقيقي بس، والشريحة بتقول
  // كام أوردر تجريبي مخفي وراها — نفس نمط شاشة المحلات.
  const [showTest, setShowTest] = useState(false);
  const board = boardRaw
    ? {
        ...boardRaw,
        ready: showTest ? boardRaw.ready : boardRaw.ready.filter((o) => !o.is_test),
        on_the_road: showTest ? boardRaw.on_the_road : boardRaw.on_the_road.filter((o) => !o.is_test),
      }
    : null;
  const hiddenTestOrders = boardRaw
    ? boardRaw.ready.filter((o) => o.is_test).length + boardRaw.on_the_road.filter((o) => o.is_test).length
    : 0;
  const [review, setReview] = useState<OpsReview | null>(null);
  // «أرقام لسه»: بنحتفظ بالصفوف نفسها مش بالعدد، عشان الفلتر يقدر يشيل
  // صفوف التجربة والعدّاد يعد الحقيقي بس (قرار ١:٢٤ ص).
  const [unverifiedRows, setUnverifiedRows] = useState<UnverifiedNumberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // أقسام اتأخرت لوحدها. البانر الأحمر للوحة اللي ما جابتش حاجة خالص؛
  // قسم واحد بطيء ما يستاهلش يخوّف صاحب التطبيق وهو بيفتح شاشته الأولى.
  const [partial, setPartial] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [deletions, setDeletions] = useState<OpsDeletion[]>([]);
  const [debt, setDebt] = useState<Record<string, number>>({});
  // «محتاج تسوية»: قراية بس. الأوردرات اللي اتلغت وفيها فلوس لسه مفتوحة،
  // ومين دفع لمين. مفيش زرار بيسوّي حاجة هنا — القرار قراره.
  const [settle, setSettle] = useState<NeedsSettlement[]>([]);
  // الشهادة الصحية للمطابخ البيتية: قراية بس، ومفيش زرار. بادج بعدد اللي
  // محتاج تدخّل، وقايمة بالأيام الفاضلة قبل الإيقاف.
  const [healthRows, setHealthRows] = useState<HealthRow[]>([]);
  // دفتر الكاش المفتوح: الأوبس تقفل صف واحد بسبب مكتوب. قراية وتأكيد بس.
  const [ledger, setLedger] = useState<OpenLedgerRow[]>([]);
  const [ledgerNote, setLedgerNote] = useState<Record<string, string>>({});
  // إزاي الفلوس رجعت لكل صف — إجباري قبل القفل (0325).
  const [ledgerHow, setLedgerHow] = useState<Record<string, SettleHow | undefined>>({});
  const [ledgerBusy, setLedgerBusy] = useState<string | null>(null);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  // ملاحظات الدفتر بتتكتب من الداتابيز بالإنجليزي (0153/0154/0155). اللي
  // بيقرا الشاشة دي أوبس مصري، مش مبرمج — فبتتترجم عند العرض، والنص الأصلي
  // في الداتابيز ما بيتغيّرش.
  const ledgerNoteAr = (note: string | null | undefined): string | null => {
    if (!note) return null;
    if (note.startsWith('platform_borne: order cancelled after the courier paid the shop')) {
      return 'المنصة تحمّلت: الأوردر اتلغى بعد ما المندوب دفع للمحل — المبلغ مستحق للمندوب لحد ما يتسوّى';
    }
    if (note.startsWith('platform_borne: order closed after the courier paid the shop')) {
      return 'المنصة تحمّلت: الأوردر اتقفل بعد ما المندوب دفع للمحل';
    }
    return note;
  };
  const [settleRows, setSettleRows] = useState<SettlementRow[]>([]);
  // سبب علامة «محتاج تدخّل» لكل أوردر — اللي بيتصل بالمحل لازم يعرف يقول إيه.
  const [helpReasons, setHelpReasons] = useState<Record<string, string>>({});
  const [settleNames, setSettleNames] = useState<Record<string, string>>({});
  // حالة كل مندوب من نفس الاستعلام اللي بياخد منه الدين: الشاشة كانت بتعرض
  // اللي لسه في المراجعة على إنه «متاح» بياخد أوردرات، وبتطبع تقييم 5 لحد
  // معندوش ولا أوردر.
  const [roster, setRoster] = useState<Record<string, { approved: boolean; ratingAvg: number | null; ratingCount: number }>>({});
  // رقم اللوحة اللي المندوب كتبه. العمود لسه مش موجود، فبنقراه لو موجود
  // وبنسيب الباقي «مش مكتوب» بدل ما الشاشة تقع.
  const [plates, setPlates] = useState<Record<string, string | null>>({});
  // القاعدة على اللوحة كلها: كل أكشن بينجح بيقول إنه نجح، والفشل بيقول سببه.
  // من غير ده، اللي بيدوس بيشوف الشاشة زي ما هي ويفتكر إن الدوسة ما وصلتش.
  const [done, setDone] = useState<string | null>(null);
  // شرح الأرقام تحت ⓘ: مقفول في الأول عشان الشغل يبقى فوق.
  const [legend, setLegend] = useState(false);
  // العلامة اللي اتشالت بتختفي من الشاشة فوراً، مش بعد ما الريفريش يرجع.
  const [cleared, setCleared] = useState<Record<string, true>>({});
  // كل الخمسة شرايح بتعمل نفس الحاجة: بتضغط، بتفلتر اللوحة على القسم بتاعها،
  // وبتضغط تاني بترجع. شريحة بتبان زرار ومش بتعمل حاجة أسوأ من شريحة ساكتة.
  const [focus, setFocus] = useState<'waiting' | 'ready' | 'road' | 'help' | 'delivered' | 'apps' | 'deletions' | null>(null);
  const helpOnly = focus === 'help';
  // الدوسة على الشريحة لازم تودّي القسم قدام اللي بيدوس، مش تحطه في الصفحة
  // وبس. على الويب الـView عنصر DOM فـscrollIntoView بتوصله؛ على الموبايل
  // الدالة مش موجودة، والقسم أصلاً بقى أول حاجة تحت الشرايط.
  const helpRef = useRef<{ scrollIntoView?: (opts?: { behavior?: string; block?: string }) => void } | null>(null);
  useEffect(() => {
    if (!helpOnly) return;
    const timer = setTimeout(() => {
      helpRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => clearTimeout(timer);
  }, [helpOnly]);
  // العدّاد من الأوردرات الحية بس. العلم ممكن يفضل على أوردر اتقفل، والعدّاد
  // اللي بيقول ١ ومفيش وراه حاجة بيعلّم المشغّل يتجاهل الشريحة.
  const liveHelpCount = board ? [...board.ready, ...board.on_the_road].filter((o) => o.needs_help).length : 0;
  // الأوردر اللي عليه علامة «محتاج تدخّل» مكانه شاشة الحل، مش قايمة «في الطريق»:
  // كان بيظهر في الاتنين، واللي بيتابع الطريق كان بيحسبه أوردر عادي.
  // الأوردر المعلّم كان بيتشال من «في الطريق» وبيتحط في «محتاج تدخّل» بس.
  // لو القايمة التانية مش ظاهرة على الشاشة، الأوردر بيختفي من الاتنين — ده اللي
  // حصل مع #83QH. دلوقتي بيفضل في الطريق كمان، وعليه بادج خطر.
  const roadClean = board ? board.on_the_road : [];
  // المحلات اللي لسه في المراجعة بتطلع في نفس الاستعلام اللي بيرسم كارت
  // المراجعة، فبنستبعدها من رَوستر المحلات بالـid بدل ما نخممّن عمود.
  const pendingShopIds = new Set((review?.shops ?? []).map((shop) => shop.id));
  // الرقم اللي على الشريحة هو نفس اللي على عنوان الكارت: مناديب + محلات +
  // طلبات تغيير باسورد. طلب الباسورد كان بيظهر في الكارت ومش في العدّاد.
  // طابور المراجعة بيلبس نفس قاعدة التجريبي (قرار ١:٢٤ ص): الحقيقي بس هو اللي
  // بيتعد واللي بيظهر. الأرقام: محل واحد حقيقي وصفر مناديب، والباقي تجربة.
  const reviewShown: OpsReview | null = review
    ? {
        ...review,
        shops: showTest ? review.shops : review.shops.filter((shop) => !shop.is_test),
        couriers: showTest ? review.couriers : review.couriers.filter((courier) => !courier.is_test),
      }
    : null;
  const hiddenTestReview = review
    ? review.shops.filter((shop) => shop.is_test).length + review.couriers.filter((courier) => courier.is_test).length
    : 0;
  const unverifiedShown = showTest ? unverifiedRows : unverifiedRows.filter((row) => !row.is_test);
  // المناديب: التجريبي مخفي افتراضيًا زي كل حاجة تانية (قرار ١:٣٨ ص).
  const couriersShown = showTest ? (board?.couriers ?? []) : (board?.couriers ?? []).filter((courier) => !courier.is_test);
  const hiddenTestCouriers = (board?.couriers.length ?? 0) - couriersShown.length;
  const hiddenTestUnverified = unverifiedRows.length - unverifiedShown.length;
  const waitingDecision =
    (reviewShown?.couriers.length ?? 0) + (reviewShown?.shops.length ?? 0) + (reviewShown?.resets.length ?? 0);
  const toggleFocus = (next: 'waiting' | 'ready' | 'road' | 'help' | 'delivered' | 'apps' | 'deletions') =>
    setFocus((prev) => (prev === next ? null : next));
  const [cancelFor, setCancelFor] = useState<{ id: string; code: string; picked: boolean } | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  // الرفض وطلب المستند على كارت المراجعة: الاتنين لازم يكونوا موجودين في كل
  // حالة، عشان حساب مستنده ناقص مايبقاش طريق مسدود وراه زرار واحد بس.
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string | null>(null);
  const [waitingShops, setWaitingShops] = useState<{ order_id: string; code: string; status: string; placed_at: string; dropoff_address: string; zone: string | null; is_test?: boolean }[]>([]);
  // عدد الأوردرات المستنية المحلات: مصدر واحد. القايمة اللي بتترسم، ولو
  // الاستعلام التاني وقع بنقول الرقم اللي اللوحة شايفاه بدل ما الكارت يختفي.
  const waitingOnShops = Math.max(waitingShops.length, board ? board.counts.placed + board.counts.confirmed : 0);

  // المحل اللي قَبِل الأوردر وبعدين سابه بيجهّز: مفيش أي حاجة بتقفله، فالأوردر
  // بيقعد ساعات ومحدش شايفه. مش بنلغيه — الأكل اتعمل والفلوس فلوسه — بنرفعه
  // لـ«محتاج تدخل» بسبب واضح، والقرار قرار المكتب.
  const STALE_PREP_MINUTES = 45;
  // opsWaitingOnShops() بترجع حالة الأوردر نفسه (placed/confirmed) مش حالة
  // وقفة المحل. «المحل بيجهّز» = confirmed: المحل قَبِل وبدأ، و«placed» لسه
  // مستني رد المحل وله ساعته (15 دقيقة) اللي بتقفله.
  const stalePrep = waitingShops
    // أوردر تجريبي مش «محتاج تدخّل» حقيقي (قرار ١:٣٨ ص).
    .filter((w) => showTest || !w.is_test)
    .filter((w) => w.status === 'confirmed')
    .map((w) => ({ ...w, minutes: Math.floor((Date.now() - new Date(w.placed_at).getTime()) / 60000) }))
    .filter((w) => w.minutes >= STALE_PREP_MINUTES)
    .filter((w) => !cleared[w.order_id]);
  const helpTotal = liveHelpCount + stalePrep.length;
  // فلوس كل أوردر المفتوحة: بترتّب «محتاج تدخّل» وبتبان على الكارت نفسه.
  const orderCash = openCashByOrder(ledger);
  // دفتر الكاش بيلبس نفس قاعدة الأوردرات: صفوف التجربة مخفية افتراضيًا وبتظهر
  // بنفس الشريحة. العدّاد فوق بيعرض الصفوف الظاهرة بس، عشان الرقم اللي فوق
  // يطابق اللي تحت بالظبط.
  const ledgerShown = showTest ? ledger : ledger.filter((row) => !row.is_test);
  const hiddenTestLedger = ledger.length - ledgerShown.length;
  // الشهادة الصحية بنفس القاعدة (قرار ١:١٧ ص): العدّاد والليستة للحقيقي بس.
  const healthShown = showTest ? healthRows : healthRows.filter((row) => !row.is_test);
  const hiddenTestHealth = healthRows.length - healthShown.length;


  // كل نداء في اللوحة بيمشي بسقف زمني. الطلب اللي بيعلّق (شبكة، أو قفل صفوف
  // جوه dispatch_sweep اللي ops_board بينده) كان بيسيب الشاشة على «بنفتح
  // اللوحة…» للأبد، واللي بيدوس يفتكر التطبيق وقع. لما السقف يعدي بنقول إن
  // الشبكة ما ردّتش وبنوريه زرار تحديث، بدل انتظار مفتوح.
  const LOAD_DEADLINE_MS = 12000;
  const load = useCallback(async () => {
    try {
      setError(null);
      setPartial([]);
      // اللوحة وطابور المراجعة مش متعتمدين على بعض: بالتوازي. قبل كده كانوا
      // ورا بعض، والاتنين أغلى نداءين في الشاشة.
      const [boardRows, queue] = await Promise.all([
        withDeadline(opsBoard(), LOAD_DEADLINE_MS),
        withDeadline(opsReviewQueue(), LOAD_DEADLINE_MS),
      ]);
      setBoard(boardRows);
      setReview(queue);
      // طابور الأرقام غير المتأكدة: للعلم بس. فشله ما يوقفش اللوحة.
      opsUnverifiedNumbers()
        .then((rows) => setUnverifiedRows(rows))
        .catch(() => undefined);
      // دفتر الكاش المفتوح: فشله ما يوقفش اللوحة.
      opsOpenLedgerRows(300)
        .then((rows) => setLedger(rows))
        .catch(() => setLedger([]));
      // أسباب «محتاج تدخّل»: للعلم بس، وفشلها ما يوقفش اللوحة.
      opsHelpReasons()
        .then((rows) => setHelpReasons(rows))
        .catch(() => setHelpReasons({}));
      // الشهادة الصحية: قراية بس، وفشلها ما يوقفش اللوحة.
      opsHealthCertificates()
        .then((rows) => setHealthRows(rows))
        .catch(() => setHealthRows([]));
      // التسوية: فشلها ما يوقفش اللوحة، بس ما نكدبش: بنفضّيها بدل ما نعرض أرقام قديمة.
      opsNeedsSettlement()
        .then(async (rows) => {
          setSettle(rows);
          if (rows.length === 0) {
            setSettleRows([]);
            return;
          }
          const ledger = await opsSettlementRows(rows.map((row) => row.order_id)).catch(() => []);
          setSettleRows(ledger);
          const couriers = [...new Set(rows.map((row) => row.courier_id).filter((id): id is string => !!id))];
          if (couriers.length > 0) {
            const names = await supabase.from('profiles').select('id, full_name').in('id', couriers);
            setSettleNames(
              Object.fromEntries(((names.data ?? []) as { id: string; full_name: string | null }[]).map((row) => [row.id, row.full_name ?? ''])),
            );
          }
        })
        .catch(() => {
          setSettle([]);
          setSettleRows([]);
        });
      if (queue.couriers.length > 0) {
        const ids = queue.couriers.map((row) => row.profile_id);
        const withPlate = await supabase.from('couriers').select('profile_id, plate_number').in('profile_id', ids);
        // العمود لسه مجاش: بنقرا اللي موجود ونسيب الباقي فاضي.
        const rows = withPlate.error
          ? ((await supabase.from('couriers').select('profile_id').in('profile_id', ids)).data ?? [])
          : (withPlate.data ?? []);
        setPlates(
          Object.fromEntries(
            (rows as unknown as Record<string, unknown>[]).map((row) => [
              row.profile_id as string,
              (row.plate_number as string) ?? null,
            ]),
          ),
        );
      }
      const late: string[] = [];
      setDeletions(
        await withDeadline(opsDeletionQueue(), LOAD_DEADLINE_MS).catch(() => {
          late.push('طلبات الحذف');
          return [];
        }),
      );
      const couriers = await withDeadline(opsCouriers(), LOAD_DEADLINE_MS).catch(() => {
        late.push('المناديب');
        return [] as Awaited<ReturnType<typeof opsCouriers>>;
      });
      setPartial(late);
      setDebt(Object.fromEntries(couriers.map((c) => [c.profile_id, c.cancelled_debt_cents])));
      setRoster(
        Object.fromEntries(
          couriers.map((c) => [
            c.profile_id,
            { approved: c.review_status === 'approved', ratingAvg: c.rating_avg ?? null, ratingCount: c.rating_count ?? 0 },
          ]),
        ),
      );
      // مش جزء من اللوحة: لو الاستعلام ده وقع، اللوحة تفضل شغالة بدونه.
      setWaitingShops(await withDeadline(opsWaitingOnShops(), LOAD_DEADLINE_MS).catch(() => []));
    } catch (caught) {
      const message = String((caught as Error)?.message ?? '');
      setError(
        message === 'TIMEOUT'
          ? 'اللوحة ما جابتش رد في ١٢ ثانية. دوس «تحديث» تاني — لو اتكررت، الشبكة عندك بطيئة أو السيرفر مشغول.'
          : readableDbError(message),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // The board keeps itself current: ops may read every order, so each new
  // basket and each status change arrives here and refreshes the board without
  // a manual pull.
  useEffect(() => {
    // كل تغيير في الأوردر كان بيعمل load كامل. تحت حمل (٥٠ أوردر في اللحظة)
    // ده بيبقى عشرات الاستعلامات المتزامنة، وواحد منهم بيعدي الـstatement
    // timeout فتطلع اللوحة فاضية. بنلمّ التحديثات في واحد كل ٢.٥ ثانية.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel('ops-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          load();
        }, 2500);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  /** أسباب الإلغاء من القايمة المقفولة اللي العميل بيقراها، مش كلام حر. */
  const OPS_CANCEL_REASONS = [
    'المحل ما ردّش على الأوردر.',
    'المحل مش قادر يجهّز الأوردر.',
    'العميل طلب إلغاء الأوردر.',
    'الأوردر اتلغى من الإدارة.',
  ];

  /** الأوردر اللي المندوب ماسكه: أول سببين فوق بيبقوا كلام غلط عن أوردر المحل
   *  استلمه وطبخه وسلّمه. القايمة هنا بتتغير مع حالة الأوردر، والعميل بيقرا
   *  نفس الجملة اللي اتختارت. */
  const OPS_CANCEL_REASONS_PICKED = [
    'المندوب مقدرش يوصّل الأوردر.',
    'المندوب مش لاقي العنوان.',
    'محدش رد على المندوب.',
    'العميل طلب إلغاء الأوردر.',
    'الأوردر اتلغى من الإدارة.',
  ];

  /**
   * إلغاء أوردر لسه ماشي. دوسة واحدة بتنفّذ: السبب اللي اتختار من القايمة
   * المقفولة هو التأكيد، والزرار نفسه بيسممّي الأوردر اللي هيتلغي. الشيت
   * بقى خطوة زيادة بنفس الاسم، وده اللي بيعلّم الناس يدوسوا مرتين.
   */
  function cancelBlock(id: string, code: string, picked: boolean) {
    return (
      <View style={{ gap: 6 }}>
        <P muted style={text}>سبب الإلغاء (لازم تختار واحد)</P>
        {(cancelFor?.picked ? OPS_CANCEL_REASONS_PICKED : OPS_CANCEL_REASONS).map((line) => (
          <Btn key={line} small kind={cancelReason === line ? 'primary' : 'secondary'} label={line} onPress={() => setCancelReason(line)} />
        ))}
        <Btn
          small
          kind="danger"
          label={cancelReason ? `ألغِ الأوردر #${code}` : 'اختار سبب الأول'}
          disabled={!cancelReason}
          busy={busy === `cancel:${id}`}
          onPress={async () => {
            await act(
              `cancel:${id}`,
              async () => {
                if (picked) await opsForceCancel(id, cancelReason);
                else await opsCancel(id, cancelReason);
                setCancelFor(null);
                setCancelReason('');
              },
              `الأوردر #${code} اتلغى.`,
            );
          }}
        />
        <P muted style={text}>العميل هيشوف السبب ده على شاشته، والأوردر هيقفل خلاص.</P>
        <Btn small kind="secondary" label={t('close')} onPress={() => { setCancelFor(null); setCancelReason(''); }} />
      </View>
    );
  }

  /**
   * رفض الحساب. الرفض مش بيتقفل ومش بيتخبّى: الحساب اللي مستنده ناقص لازم
   * الأوبس تقدر تقوله «مش مناسب» دلوقتي، مش تستنى المستند اللي ممكن عمره ما
   * يوصل. السبب إجباري لأنه هو اللي صاحب الحساب بيقراه لوحده.
   */
  function rejectBlock(key: string, kind: 'shop' | 'courier', id: string, name: string, reasons: readonly string[]) {
    return (
      <View style={{ gap: 6 }}>
        <P muted style={text}>سبب الرفض (لازم تختار واحد — صاحب الحساب هو اللي هيقراه لوحده)</P>
        {reasons.map((line) => (
          <Btn key={line} small kind={rejectReason === line ? 'danger' : 'secondary'} label={line} onPress={() => setRejectReason(line)} />
        ))}
        <Btn
          small
          kind="danger"
          label={rejectReason ? `ارفض «${name}»` : 'اختار سبب الأول'}
          disabled={!rejectReason}
          busy={busy === key}
          onPress={async () => {
            await act(
              key,
              async () => {
                await opsSetReview(kind, id, 'rejected', rejectReason);
                setRejectFor(null);
                setRejectReason('');
              },
              `«${name}» اترفض، والسبب وصل لصاحبه.`,
            );
          }}
        />
        <P muted style={text}>الحساب مش هيشتغل، والسبب هو اللي هيقراه لوحده.</P>
        <Btn small kind="secondary" label={t('close')} onPress={() => { setRejectFor(null); setRejectReason(''); }} />
      </View>
    );
  }

  /**
   * اطلب المستند: بيبعت إشعار لصاحب الحساب باللي ناقص. لو مفيش تليفون مسجّل
   * بنقولها صريحة، لأن «تم» على إشعار ما وصلش أسوأ من مفيش إشعار.
   */
  async function askDocument(key: string, kind: 'shop' | 'courier', id: string, who: string) {
    setBusy(key);
    setError(null);
    setDone(null);
    try {
      const res = await opsRequestDocument(kind, id);
      const what = res.missing.length > 0 ? res.labels : 'نسخة أوضح من المستندات';
      setDone(
        res.pushed > 0
          ? `الطلب وصل على تليفون ${who}: ${what}.`
          : `مفيش تليفون مسجّل لـ${who}، فالإشعار ماتبعتش. كلّمه على الرقم اللي فوق وقوله ناقصه إيه.`,
      );
      await load();
    } catch (caught) {
      reportHandled(`ops ${key}`, caught);
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  /**
   * سطر التسلسل: اللي خلص واللي جاي. والحساب المعتمد مبقاش له «جاي» — السطر
   * اللي بيقول «جاي: الموافقة» فوق كارت مكتوب عليه «معتمد خلاص» بيوعد بخطوة
   * اتعملت خلاص، وده بالظبط اللي بيلخبط اللي بيقرا الكارت.
   */
  function sequenceLine(approved: boolean, numberConfirmed: boolean): string {
    if (approved) {
      return numberConfirmed ? 'خلصت: تأكيد الرقم والموافقة' : 'خلصت: الموافقة';
    }
    return numberConfirmed ? 'خلصت: تأكيد الرقم — جاي: الموافقة' : 'خلصت: لسه — جاي: تأكيد الرقم';
  }

  async function act(key: string, run: () => Promise<void>, okLine = 'تم.') {
    setBusy(key);
    setError(null);
    setDone(null);
    try {
      await run();
      setDone(okLine);
      await load();
    } catch (caught) {
      reportHandled(`ops ${key}`, caught);
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading label={t('loadingBoard')} />;
  if (!board) {
    // شاشة فاضية بسطر خطأ = طريق مسدود. لازم زرار تحديث جنبه.
    return (
      <Screen>
        <Note tone="danger">{error ?? t('boardUnavailable')}</Note>
        <View style={styles.gap} />
        <Btn label={t('refresh')} onPress={() => { setLoading(true); load(); }} />
      {focus === null || focus === 'deletions' ? (
        <Card>
          <H2 style={text}>{`${t('opsDeletionsTitle')} · ${deletions.length}`}</H2>
          <OpsDeletions items={deletions} onChanged={load} />
        </Card>
      ) : null}

      <BiometricSetting />
      <Btn label={t('signOut')} kind="ghost" onPress={() => signOut()} />
      </Screen>
    );
  }

  const available = couriersShown.filter((courier) => courier.is_available);

  return (
    <Screen
      header={
        <AppBar
          title={t('opsTitle')}
          right={
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Tap onPress={() => router.push('/admin' as never)} accessibilityLabel="أرقام النهاردة">
                <View style={styles.hdrBtn}>
                  <Icon name="grid" size={18} color={color.ink} />
                </View>
              </Tap>
              <Tap onPress={load} accessibilityLabel={t('refresh')}>
                <View style={styles.hdrBtn}>
                  <Icon name="refresh" size={18} color={color.ink} />
                </View>
              </Tap>
            </View>
          }
        />
      }>
      <View style={styles.page}>
      {error ? <Note tone="danger">{error}</Note> : null}
      {!error && partial.length ? (
        <Note tone="warn">{`القسم ده اتأخر ومش في اللوحة: ${partial.join('، ')}. باقي الأرقام شغالة.`}</Note>
      ) : null}
      {done ? <Note tone="ok">{done}</Note> : null}

      {/* أول حاجة على الشاشة هي اللي محتاجة قرار، مش خمس شرايح أوردرات.
          أربع أرقام، وكل رقم بيفتح اللي وراه. */}
      <Card>
        {/* الشرح كان سطرين في نص الكارت وبيقول نفس اسمين الشرايط، وواحد
            منهم غلط. مكانه تحت ⓘ، يتفتح لما حد يحب، والقاري بيلاقي الشغل الأول. */}
        <CardHead
          title="اللي مستني منك"
          infoLabel="الأرقام دي معناها إيه"
          onInfo={() => setLegend((v) => !v)}
        />
        <View style={styles.chips}>
          {/* الأوردر المعلّم الأول: ده اللي بيوقف حد في الشارع دلوقتي. */}
          <StatChip
            label={t('needsHelp')}
            value={helpTotal}
            alert={helpTotal > 0}
            active={helpOnly}
            onPress={() => toggleFocus('help')}
          />
          <StatChip
            label="مستني قرارك"
            value={waitingDecision}
            alert={waitingDecision > 0}
            active={focus === 'apps'}
            onPress={() => toggleFocus('apps')}
          />
          <StatChip label={t('readyNoCourier')} value={board.counts.ready} active={focus === 'ready'} onPress={() => toggleFocus('ready')} />

      {/* الشريحة قعدة جوّه صف الشرايط نفسه. أول مرة حطّيتها في غلاف
          flexDirection: row جوّه الصف، الغلاف أخد عرض المحتوى وانهار على عمود
          حرف ورا حرف — الشيب لازم يبقى ابن الصف مباشرة عشان ياخد ٤٧٪ زي أخواته. */}
      {/* مش رقم KPI: ده مفتاح عرض. شكل شيب صغير بعين مفتوحة/مقفولة، عشان
          اللي بيبص يعرف إنه بيتدوس، وميتلخبطش مع الأرقام اللي جنبه. */}
      {hiddenTestOrders + hiddenTestLedger + hiddenTestHealth + hiddenTestReview + hiddenTestUnverified + hiddenTestCouriers > 0 ? (
        <Tap onPress={() => setShowTest((v) => !v)} style={styles.testChip} accessibilityLabel="إظهار أو إخفاء أوردرات التجربة">
          <Icon name={showTest ? 'eye' : 'eyeOff'} size={15} color={color.muted} />
          <Text style={styles.testChipText}>{showTest ? 'التجريبي ظاهر' : 'التجريبي مخفي'}</Text>
          <Text style={styles.testChipValue}>{hiddenTestOrders + hiddenTestLedger + hiddenTestHealth + hiddenTestReview + hiddenTestUnverified + hiddenTestCouriers}</Text>
        </Tap>
      ) : null}
          {/* أرقام لسه ما اتأكدتش: مش شرط على العميل (قراره ٧٣)، بس الإدارة
              لازم تشوفها. الدوسة بتودي لقايمة العملاء مفلترة على اللي لسه. */}
          <StatChip
            label="أرقام لسه"
            value={unverifiedShown.length}
            alert={unverifiedShown.length > 0}
            onPress={() => router.push('/admin/numbers' as never)}
          />
          <StatChip
            label="طلبات حذف"
            value={deletions.length}
            alert={deletions.length > 0}
            active={focus === 'deletions'}
            onPress={() => toggleFocus('deletions')}
          />
        </View>
        {legend ? (
          <P muted style={text}>
            {'مستني قرارك: حسابات محلات أو مناديب مستنية موافقة. محتاج تدخّل: أوردر عليه علامة إنه اتأخر أو المحل سابه. جاهز ومفيش مندوب: أوردر خلص من المحل ومحدش خده. طلبات حذف: ناس طالبة تقفل حسابها.'}
          </P>
        ) : null}
      </Card>

      {/* دفتر الكاش المفتوح: كل صف لوحده، بسبب مكتوب. مفيش إغلاق جماعي هنا —
          لو صف غلط اتقفل مع الباقي يضيع الأثر. */}
      {/* الدفتر ٧٠ صف، ولما «محتاج تدخّل» مفعّل القسم بتاعه كان بيتحط تحته —
          يعني الدوسة بتعمل حاجة والشاشة ما بتتغيّرش في نظر اللي بيدوس. */}
      {!helpOnly && ledgerShown.length > 0 ? (
        <Card>
          <H2 style={text}>{`دفتر الكاش المفتوح · ${ledgerShown.length}`}</H2>
          <P muted style={text}>
            صف واحد في المرة: اكتب سبب الإغلاق وبعدها اقفل. الإغلاق دفتري — مفيش تحويل فلوس من هنا.
          </P>
          {ledgerError ? <Note tone="danger">{ledgerError}</Note> : null}
          {ledgerShown.map((row) => (
            <View key={row.id} style={{ gap: 6, paddingVertical: 8 }}>
              <Row
                label={`${LEDGER_KIND_AR[row.kind] ?? row.kind}${row.order_code ? ` · #${row.order_code}` : ''}`}
                value={egp(row.amount_cents)}
              />
              <P muted>
                {[
                  row.courier_name ?? (row.courier_id ? 'مندوب مش معروف' : null),
                  row.shop_name,
                  row.order_status,
                  new Date(row.created_at).toLocaleDateString('ar-EG'),
                  ledgerNoteAr(row.note),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </P>
              <Field
                label="سبب الإغلاق (مطلوب)"
                value={ledgerNote[row.id] ?? ''}
                onChangeText={(value) => setLedgerNote((prev) => ({ ...prev, [row.id]: value }))}
                placeholder="مثال: الأوردر اتلغى قبل التسليم — مفيش استحقاق"
              />
              {/* إزاي الفلوس رجعت: اختيار واحد إجباري قبل القفل. الصف المفتوح
                  معناه فلوس في إيد حد، وقفله بسبب وبس بيسيب السؤال الحقيقي. */}
              <P muted style={text}>الفلوس رجعت إزاي؟</P>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {SETTLE_HOW_AR.map((choice) => (
                  <Btn
                    key={choice.id}
                    small
                    kind={ledgerHow[row.id] === choice.id ? 'primary' : 'ghost'}
                    label={choice.label}
                    onPress={() => setLedgerHow((prev) => ({ ...prev, [row.id]: choice.id }))}
                  />
                ))}
              </View>
              <Btn
                label="اقفل الصف"
                kind="secondary"
                small
                busy={ledgerBusy === row.id}
                disabled={(ledgerNote[row.id] ?? '').trim().length < 5 || !ledgerHow[row.id]}
                onPress={async () => {
                  const how = ledgerHow[row.id];
                  if (!how) {
                    setLedgerError('اختار الأول: الفلوس رجعت إزاي؟');
                    return;
                  }
                  setLedgerBusy(row.id);
                  setLedgerError(null);
                  try {
                    await opsSettleLedgerRow(row.id, (ledgerNote[row.id] ?? '').trim(), how);
                    setLedger((prev) => prev.filter((line) => line.id !== row.id));
                  } catch (caught) {
                    setLedgerError(readableDbError((caught as Error).message));
                  } finally {
                    setLedgerBusy(null);
                  }
                }}
              />
              <Divider />
            </View>
          ))}
        </Card>
      ) : null}

      {/* الشهادة الصحية: مطابخ البيت اللي مهلة شهادتها خلصت أو قربت تخلص أو
          شهادتها اترفضت. قراية بس — القرار قراره، ومفيش أي إيقاف بيتعمل من هنا. */}
      {!helpOnly && healthShown.filter((row) => row.health?.required && row.health?.grace_ends_on && !row.health?.has_certificate).length > 0 ? (
        <Card>
          <H2 style={text}>
            {`الشهادة الصحية · ${healthShown.filter((row) => row.health?.required && row.health?.grace_ends_on && !row.health?.has_certificate).length}`}
          </H2>
          <P muted style={text}>
            مطابخ بيتية متوافق عليها ولسه من غير شهادة صحية. بعد المهلة بتوقف استقبال أوردرات جديدة، وصفحتها وأوردراتها الشغالة بتكمّل. المطابخ اللي لسه في المراجعة مش هنا — مهلتها بتبدأ من الموافقة.
          </P>
          {healthShown
            .filter((row) => row.health?.required && !row.health?.has_certificate)
            .map((row) => {
              const days = row.health?.days_left;
              const state = row.health?.refused
                ? row.health?.certificate_status === 'declined'
                  ? 'قالت إنها مش معاها'
                  : 'مرفوضة'
                : days === null || days === undefined
                  ? 'لسه ما اتوافقش على الحساب'
                  : days < 0
                    ? `متأخرة ${Math.abs(days)} يوم`
                    : `فاضل ${days} يوم`;
              return (
                <View key={row.shop_id} style={{ gap: 3, paddingVertical: 6 }}>
                  <Row label={row.name} value={state} />
                  <P muted>
                    {[row.phone, row.grace_ends_on ? `المهلة لحد ${row.grace_ends_on}` : null, row.health?.certificate_note]
                      .filter(Boolean)
                      .join(' · ')}
                  </P>
                  <Divider />
                </View>
              );
            })}
        </Card>
      ) : null}

      {/* «محتاج تسوية»: أوردرات اتلغت وفيها فلوس لسه مفتوحة في cash_ledger.
          الشاشة دي بتعرض بس — مفيش زرار بيسوّي ولا بيغيّر حالة، لأن القرار
          بتاعه هو. المصدر `ops_needs_settlement()` (بترفض لغير الأوبس)،
          والتفصيل من صفوف cash_ledger المفتوحة نفسها. */}
      {!helpOnly && settle.length > 0 ? (
        <Card>
          <H2 style={text}>{`محتاج تسوية · ${settle.length}`}</H2>
          <P muted style={text}>أوردرات اتلغت وفلوسها لسه مفتوحة — قراية بس، مفيش حاجة بتتغيّر من هنا.</P>
          {settle.map((row) => {
            const rows = settleRows.filter((line) => line.order_id === row.order_id);
            const courierName = row.courier_id ? settleNames[row.courier_id] ?? '' : '';
            return (
              <View key={row.order_id} style={{ gap: 3, paddingVertical: 6 }}>
                <Row
                  label={`\u2066#${row.code}\u2069 · ${row.shops ?? '—'}`}
                  value={egp(row.open_cents)}
                />
                <P muted>
                  {[
                    row.cancelled_at ? new Date(row.cancelled_at).toLocaleDateString('ar-EG') : null,
                    courierName ? `المندوب: ${courierName}` : row.courier_id ? 'المندوب: حساب مش معروف' : null,
                    row.cancel_reason,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </P>
                {rows.map((line, index) => (
                  <P key={`${row.order_id}-${index}`} muted>
                    {line.kind === 'courier_paid_shop'
                      ? `المندوب دفع للمحل ${egp(line.amount_cents)} — المحل مستحق له`
                      : `المندوب قبض من العميل ${egp(line.amount_cents)} — مع المندوب`}
                  </P>
                ))}
                <Divider />
              </View>
            );
          })}
          <Row label="المجموع المفتوح" value={egp(settle.reduce((sum, row) => sum + row.open_cents, 0))} strong />
        </Card>
      ) : null}

      {/* الشريحة اللي بتفلتر على حاجة فاضية كانت بتبان ميتة: مفيش أي حاجة
          بتتغير على الشاشة. دلوقتي كل شريحة بتعمل حاجة ظاهرة، حتى لو الفاضي. */}
      {focus && focus !== 'delivered' && (
        (focus === 'waiting' && board.counts.placed + board.counts.confirmed === 0) ||
        (focus === 'ready' && board.counts.ready === 0) ||
        (focus === 'road' && board.counts.on_the_road === 0) ||
        (focus === 'help' && helpTotal === 0)
      ) ? (
        <Card>
          <Note>
            {focus === 'waiting'
              ? 'مفيش أوردرات مستنية المحلات دلوقتي.'
              : focus === 'ready'
                ? 'مفيش أوردرات جاهزة ومستنية مندوب دلوقتي.'
                : focus === 'road'
                  ? 'مفيش أوردرات في الطريق دلوقتي.'
                  : 'مفيش أوردر محتاج تدخّل دلوقتي.'}
          </Note>
          <Btn small kind="ghost" label={t('close')} onPress={() => setFocus(null)} />
        </Card>
      ) : null}

      {focus === 'delivered' ? (
        <Card>
          <H2 style={text}>{`${t('deliveredToday')} · ${board.counts.delivered_today}`}</H2>
          <P muted style={text}>القايمة الكاملة في لوحة الإدارة.</P>
          <Btn small kind="secondary" label="افتح لوحة الإدارة" onPress={() => router.push('/admin/orders' as never)} />
          <Btn small kind="ghost" label={t('close')} onPress={() => setFocus(null)} />
        </Card>
      ) : null}

      {focus === null || focus === 'waiting' ? waitingOnShops > 0 ? (
        <Card>
          {/* الأوردر اللي لسه مستني المحلات كان بيعدّ في رقم ومش بيتعرض في
              لستة، فأوبس بيبص على اللوحة مايشوفهوش. ده بيوريه زي ما هو. */}
          <H2 style={text}>{`${t('waitingForShops')} · ${waitingOnShops}`}</H2>
          {waitingShops.length < waitingOnShops ? (
            <P muted style={text}>
              {`اللوحة شايفة ${waitingOnShops} أوردر مستني المحلات، والقايمة فيها ${waitingShops.length}. اضغط تحديث.`}
            </P>
          ) : null}
          {waitingShops.map((order) => (
            <View key={order.order_id} style={{ gap: 4 }}>
              <Row
                label={`\u2066#${order.code}\u2069 · ${order.status === 'placed' ? 'مستني المحل' : 'المحل بيجهّز'}`}
                value={`${Math.max(1, Math.round((Date.now() - new Date(order.placed_at).getTime()) / 60000))} دقيقة`}
              />
              <P muted>{order.zone ? `${order.zone} · ${order.dropoff_address}` : order.dropoff_address}</P>
              {cancelFor?.id === order.order_id ? (
                cancelBlock(order.order_id, order.code, false)
              ) : (
                <Btn small kind="danger" label="إلغاء" onPress={() => { setCancelReason(''); setCancelFor({ id: order.order_id, code: order.code, picked: false }); }} />
              )}
            </View>
          ))}
        </Card>
      ) : null : null}

      {helpOnly ? (
        <View ref={helpRef as never}>
        <Card>
          <H2 style={text}>{`${t('needsHelp')} · ${helpTotal}`}</H2>
          {/* العدد من اللوحة، والقايمة من الأوردرات اللي اللوحة بترجّعها. لو
              الرقم أكبر، بنقول كده صريح بدل ما الأوردر يختفي بلا سبب. */}
          {board.counts.needs_help > board.ready.filter((o) => o.needs_help).length + board.on_the_road.filter((o) => o.needs_help).length ? (
            <Note tone="warn">
              {`اللوحة شايفة ${board.counts.needs_help} أوردر معلّم، والقايمة فيها ${board.ready.filter((o) => o.needs_help).length + board.on_the_road.filter((o) => o.needs_help).length}. الباقي في مرحلة «مستني المحل» — تلاقيه في لوحة الإدارة.`}
            </Note>
          ) : null}
          {(() => {
            // الشكلين بيتجمعوا في لستة واحدة: اللي جاي من «جاهز» مالوش سبب مكتوب،
            // واللي جاي من «المحل قَبِل وساب» ليه. النوع مكتوب صريح عشان
            // `why` تبقى اختيارية في الاتنين بدل ما TS يستنتجها من أول عنصر.
            type Flagged = { id: string; code: string; address: string; zone: string | null; why?: string | null; cash: { collected: number; paidShop: number; owed: number } };
            const flagged: Flagged[] = [
              ...board.ready.filter((o) => o.needs_help).map((o) => ({ id: o.order_id, code: o.code, address: o.dropoff_address, zone: o.dropoff_zone ?? null, why: helpReasonLabel(helpReasons[o.order_id]), cash: orderCash[o.order_id] ?? { collected: 0, paidShop: 0, owed: 0 } })),
              ...board.on_the_road.filter((o) => o.needs_help).map((o) => ({ id: o.order_id, code: o.code, address: o.dropoff_address, zone: o.dropoff_zone ?? null, why: helpReasonLabel(helpReasons[o.order_id]), cash: orderCash[o.order_id] ?? { collected: 0, paidShop: 0, owed: 0 } })),

              // المحل قَبِل وبعدين ساب: السبب مكتوب على الكارت عشان اللي بيتصل
              // بالمحل يعرف يقول إيه من أول كلمة.
              ...stalePrep.map((o) => ({
                id: o.order_id,
                code: o.code,
                address: o.dropoff_address,
                zone: o.zone ?? null,
                why: `المحل قَبِل الأوردر وواقف على ${o.minutes} دقيقة من غير ما يخلّصه ولا يطلبه مندوب.`,
                cash: orderCash[o.order_id] ?? { collected: 0, paidShop: 0, owed: 0 },
              })),
            ]
              .filter((o) => !cleared[o.id])
              // الأوردر اللي فيه كاش مفتوح مع المندوب الأول — ده اللي ممكن يضيع
              // فلوس لو المكتب اتأخر. الأوردر بأرقام صفر ينزل آخر القايمة.
              .sort((a, b) => b.cash.collected - a.cash.collected || b.cash.paidShop - a.cash.paidShop);
            // اللوحة دي عن أوردر محتاج تدخّل من المكتب، مش عن مندوب.
            if (flagged.length === 0) return <P muted style={text}>مفيش أوردر محتاج تدخّلك دلوقتي.</P>;
            return [
              // الرقم فوق بيعدّ كل الأوردرات المعلّمة، واللستة دي فيها اللي
              // اللوحة بتعرضه. لو الرقمين مختلفين، بنقول كده بدل ما نسيب
              // اللي بيدوس يدوّر على أوردرات مش موجودة.
              flagged.length !== helpTotal ? (
                <P key="gap" muted style={text}>{`الظاهر هنا ${flagged.length} من ${helpTotal} — الباقي في مراحل اللوحة ما بتعرضهاش.`}</P>
              ) : null,
            ].concat(flagged.map((o) => (
              <View key={o.id} style={{ gap: 6 }}>
                <H2 style={text}>{`\u2066#${o.code}\u2069`}</H2>
                <P muted>{o.zone ? `${o.zone} · ${o.address}` : o.address}</P>
                {o.why ? <P muted style={text}>{o.why}</P> : null}
                {cashLine(o.cash) ? <P muted style={text}>{cashLine(o.cash)}</P> : null}
                {o.why ? null : (
                <Btn
                  small
                  kind="ghost"
                  label={t('clearFlag')}
                  busy={busy === `clear:${o.id}`}
                  onPress={() =>
                    act(
                      `clear:${o.id}`,
                      async () => {
                        await opsClearHelp(o.id);
                        setCleared((prev) => ({ ...prev, [o.id]: true }));
                      },
                      'العلامة اتشالت.',
                    )
                  }
                />
                )}
              </View>
            )));
          })()}
          <Btn small kind="secondary" label={t('close')} onPress={() => setFocus(null)} />
        </Card>
        </View>
      ) : null}

      {/* القسمين فاضيين سوا: سطر واحد بيقول الحالة، مش تلات سطور أصفار تحت
          كارت فوقه الرقم صفر أصلاً. على الموبايل التلاتة دول كانوا بياخدوا
          تلت الشاشة قبل ما يوصل لأي حاجة محتاجة شغل. */}
      {board.ready.length === 0 && board.on_the_road.length === 0 && (focus === null || focus === 'ready' || focus === 'road') ? (
        <P muted style={text}>مفيش حاجة جاهزة للاستلام، ومفيش سلة مع مندوب.</P>
      ) : null}

      {/* قسم فاضي ما بياخدش عنوان ولا شرح: سطر واحد فيه الرقم وبس. */}
      {board.ready.length === 0 && board.on_the_road.length === 0 ? null : focus === null || focus === 'ready' ? (
        board.ready.length === 0 ? (
          <P muted style={text}>{`${t('readyNoCourier')} · ${board.counts.ready}`}</P>
        ) : (
          <H2 style={[text, styles.sectionHead]}>{`${t('readyNoCourier')} · ${board.counts.ready}`}</H2>
        )
      ) : null}
      {(focus !== null && focus !== 'ready') ? null : board.ready.length === 0 ? null : (
        <View style={styles.grid}>
        {board.ready.map((order) => (
          <Card key={order.order_id} style={styles.gridItem}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <H2>{`\u2066#${order.code}\u2069`}</H2>
              <Badge
                label={order.needs_help ? t('needsHelp') : t('minutesShort', { n: order.waiting_minutes })}
                tone={order.needs_help ? 'danger' : order.waiting_minutes >= 3 ? 'warn' : 'ok'}
              />
            </View>
            <Row label={t('pickups')} value={`${order.shops_count} · ${egp(order.delivery_fee_cents)} ${t('feeWord')}`} />
            <Row label={t('payment')} value={order.payment_mode === 'cash' ? t('cash') : t('transfer')} />
            <P muted>{order.dropoff_zone ? `${order.dropoff_zone} · ${order.dropoff_address}` : order.dropoff_address}</P>
            {order.dropoff_map_url ? (
              <Btn small kind="ghost" label="افتح الخريطة" onPress={() => Linking.openURL(order.dropoff_map_url as string).catch(() => undefined)} />
            ) : null}

            {assigning === order.order_id ? (
              <View style={{ gap: 8 }}>
                {available.length === 0 ? (
                  <Note tone="danger">{t('noCourierOnline')}</Note>
                ) : (
                  available.map((courier) => (
                    /* الإسناد بيدوس عليه صباع بيسكرول في لستة أسماء متشابهة:
                       الشيت بيسممّي الأوردر والمندوب، وحالة المندوب ظاهرة قبل
                       ما تدوس، مش بعد ما الأوردر يقف مستني. */
                    <ConfirmAction
              modal
                      key={courier.profile_id}
                      trigger={`${courier.name} · ${courier.is_available ? 'متاح' : 'مش متاح'} · ${t('stopsLine', { a: String(courier.active_stops), b: String(courier.capacity_stops) })} · ${egp(
                        courier.cash_in_hand_cents,
                      )} ${courier.cash_in_hand_cents > 0 ? 'عليه للمنصة' : courier.cash_in_hand_cents < 0 ? 'معاه للمنصة' : 'مظبوط'}`}
                      title={`تسند #${order.code} لـ${courier.name}؟`}
                      lines={[
                        { label: 'الأوردر', value: `#${order.code}` },
                        { label: 'المندوب', value: courier.name },
                        { label: 'حالته', value: courier.is_available ? 'متاح' : 'مش متاح' },
                        { label: 'السلات', value: t('stopsLine', { a: String(courier.active_stops), b: String(courier.capacity_stops) }) },
                        {
                          label: courier.cash_in_hand_cents > 0 ? 'المنصة عليها له' : courier.cash_in_hand_cents < 0 ? 'معاه كاش للمنصة' : 'حسابه مظبوط',
                          value: egp(Math.abs(courier.cash_in_hand_cents)),
                        },
                      ]}
                      warning={
                        courier.is_available
                          ? undefined
                          : 'المندوب مش متاح دلوقتي. لو أسندته، الأوردر هيقف مستني لحد ما يفتح الاستلام.'
                      }
                      confirmLabel="اسند الأوردر"
                      busy={busy === `${order.order_id}:${courier.profile_id}`}
                      onConfirm={async () => {
                        await act(`${order.order_id}:${courier.profile_id}`, async () => {
                          await opsAssign(order.order_id, courier.profile_id);
                          setAssigning(null);
                        });
                      }}
                    />
                  ))
                )}
                <Btn small label={t('close')} kind="ghost" onPress={() => setAssigning(null)} />
              </View>
            ) : (
              <Btn small label={t('assignCourier')} onPress={() => setAssigning(order.order_id)} />
            )}

            {cancelling === order.order_id ? (
              <View style={{ gap: 8 }}>
                <Field
                  label={t('whyCancelled')}
                  value={note}
                  onChangeText={setNote}
                  placeholder={t('reasonCustomerSees')}
                />
                <Btn
                  small
                  kind="danger"
                  label={t('cancelTheOrder')}
                  busy={busy === `cancel:${order.order_id}`}
                  disabled={note.trim().length === 0}
                  onPress={() =>
                    act(`cancel:${order.order_id}`, async () => {
                      await opsCancel(order.order_id, note.trim());
                      setCancelling(null);
                      setNote('');
                    })
                  }
                />
                <Btn small label={t('keepIt')} kind="ghost" onPress={() => setCancelling(null)} />
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {order.needs_help && !cleared[order.order_id] ? (
                  <CantReachResolver
                    orderId={order.order_id}
                    onDone={() => setCleared((prev) => ({ ...prev, [order.order_id]: true }))}
                  />
                ) : null}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                {order.needs_help && !cleared[order.order_id] ? (
                  <View style={{ flex: 1 }}>
                    <Btn
                      small
                      kind="ghost"
                      label={t('clearFlag')}
                      busy={busy === `clear:${order.order_id}`}
                      onPress={() =>
                        act(
                          `clear:${order.order_id}`,
                          async () => {
                            await opsClearHelp(order.order_id);
                            setCleared((prev) => ({ ...prev, [order.order_id]: true }));
                          },
                          'العلامة اتشالت.',
                        )
                      }
                    />
                  </View>
                ) : null}
                <View style={{ flex: 1 }}>
                  <Btn
                    small
                    kind="danger"
                    label={t('cancel')}
                    onPress={() => {
                      setCancelling(order.order_id);
                      setNote('');
                    }}
                  />
                </View>
                </View>
              </View>
            )}
          </Card>
        ))}
        </View>
      )}
      {/* الشرح ده عن الأوردرات الجاهزة، فمالوش لازمة وهو فاضي. */}
      {board.ready.length > 0 ? <P muted style={text}>{t('flagNote')}</P> : null}

      <View style={styles.gap} />
      {board.ready.length === 0 && board.on_the_road.length === 0 ? null : focus === null || focus === 'road' ? (
        board.on_the_road.length === 0 ? (
          <P muted style={text}>{`${t('onTheRoad')} · ${board.counts.on_the_road}`}</P>
        ) : (
          <H2 style={[text, styles.sectionHead]}>{`${t('onTheRoad')} · ${board.counts.on_the_road}`}</H2>
        )
      ) : null}
      {(focus !== null && focus !== 'road') || helpOnly || (board.ready.length === 0 && board.on_the_road.length === 0) ? null : roadClean.length === 0 ? (
        <P muted style={text}>{t('noBasketWithCourier')}</P>
      ) : (
        <View style={styles.grid}>
        {roadClean.map((order) => (
          <Card key={order.order_id} style={styles.gridItem}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <H2>{orderCode(order.code)}</H2>
              {order.needs_help ? <Badge label={t('needsHelp')} tone="danger" /> : <Badge label={status(order.status)} tone="warn" />}
            </View>
            <Row label={t('courierLabel')} value={order.courier_name ?? '—'} />
            <Row label={t('pickups')} value={`${order.shops_count} · ${egp(order.delivery_fee_cents)} ${t('feeWord')}`} />
            {cashLine(orderCash[order.order_id]) ? (
              <Row label="الفلوس" value={cashLine(orderCash[order.order_id]) as string} />
            ) : null}
            <P muted>{order.dropoff_zone ? `${order.dropoff_zone} · ${order.dropoff_address}` : order.dropoff_address}</P>
            {order.dropoff_map_url ? (
              <Btn small kind="ghost" label="افتح الخريطة" onPress={() => Linking.openURL(order.dropoff_map_url as string).catch(() => undefined)} />
            ) : null}
            {/* الأوردر اللي المندوب مش قادر يوصّله كان بيتعرض هنا كارت عادي بزر
                إلغاء وبس: الكاش اللي في إيده ما كانش ظاهر، وقرار المكتب
                (رجوع للمحل / تسليم بكرة) كان مستخبي ورا شريحة «محتاج تدخّل».
                دلوقتي السبب والفلوس والقرار على الكارت نفسه. */}
            {order.needs_help && !cleared[order.order_id] ? (
              <View style={{ gap: 6 }}>
                {helpReasonLabel(helpReasons[order.order_id]) ? <P muted style={text}>{helpReasonLabel(helpReasons[order.order_id])}</P> : null}
                <CantReachResolver orderId={order.order_id} onDone={() => setCleared((prev) => ({ ...prev, [order.order_id]: true }))} />
                <Btn
                  small
                  kind="ghost"
                  label={t('clearFlag')}
                  busy={busy === `clear:${order.order_id}`}
                  onPress={() =>
                    act(
                      `clear:${order.order_id}`,
                      async () => {
                        await opsClearHelp(order.order_id);
                        setCleared((prev) => ({ ...prev, [order.order_id]: true }));
                      },
                      'العلامة اتشالت.',
                    )
                  }
                />
              </View>
            ) : null}
            {cancelFor?.id === order.order_id ? (
              cancelBlock(order.order_id, order.code, true)
            ) : (
              <Btn small kind="danger" label="إلغاء" onPress={() => { setCancelReason(''); setCancelFor({ id: order.order_id, code: order.code, picked: true }); }} />
            )}
          </Card>
        ))}
        </View>
      )}

      {(focus === null || focus === 'apps') && reviewShown && (reviewShown.shops.length > 0 || reviewShown.couriers.length > 0 || reviewShown.resets.length > 0) ? (
        <Card>
          <H2 style={text}>{`مستني قرارك · ${waitingDecision}`}</H2>
          <P muted style={text}>{t('reviewQueueBody')}</P>

          {reviewShown.shops.map((shop) => {
            const shopDocs = (shop.documents ?? []) as OpsDoc[];
            const shopDocStates = shopDocs.map((d) => ({
              kind: d.kind,
              status: d.path === 'declined' ? 'declined' : d.status,
            }));
            // المحل مالوش مستند إجباري: بطاقة صاحب المحل اختيارية (0245) وبتدّي
            // شارة «موثّق» بس. كان هنا `SHOP_DOCS` — وهي فيها `owner_id` الوحيد —
            // فكل محل من غير بطاقة كان «وافق» مقفول عليه بـ«ناقص بطاقة صاحب
            // المحل»، وده ضد القرار. القايمة الإجبارية للمحل فاضية، وفئة المحل
            // هي اللي بتقفل الزرار.
            const blockers = approveBlockers(requiredDocs('shop'), shopDocStates, shop.number_confirmed, shop.category);
            // الرقم مش قفل على الموافقة: المستندات وفئة المحل هما اللي بيمنعوا.
            // الداتا (`_recompute_review`) مش بتقرا number_confirmed أصلاً، فالزرار
            // المقفول كان سياسة مالهاش سند في الداتا، وحد يقدر يوافق من مسار
            // المستندات وهو مقفول هنا. الرقم بيفضل معروض على الكارت كحقيقة.
            const blocked = blockers.missingDocs.length > 0 || Boolean(blockers.needsCategory);
            const missing = blockers.missingDocs
              .map((kind) => (ar ? SHOP_DOCS.find((d) => d.kind === kind)?.ar : SHOP_DOCS.find((d) => d.kind === kind)?.en) ?? kind)
              .concat(blockers.needsCategory ? ['فئة المحل'] : []);
            const labels = Object.fromEntries(SHOP_DOCS.map((d) => [d.kind, ar ? d.ar : d.en]));
            return (
            <View key={shop.id} style={styles.queueRow}>
              <View style={[dirRow, { alignItems: 'center', gap: 8 }]}>
                <View style={{ flex: 1 }}>
                  <H2 style={text}>{shop.name}</H2>
                </View>
                <Badge label={t('shopWord')} />
                {/* صاحب القرار: الموافقة مش بتستنى تأكيد الرقم، لكن المحل لازم
                    يبان في اللوحة إن رقمه لسه مش متأكد — علامة على الكارت
                    نفسه، مش سطر في وسط كلام. */}
                {shop.number_confirmed ? null : <Badge label="رقم مش متأكد" tone="warn" />}
              </View>
              <Row label={t('ownerLabel')} value={shop.full_name ?? '—'} />
              <Row ltr label={t('phoneLabel')} value={shop.owner_phone ?? shop.phone ?? '—'} />
              {/* محل من غير فئة بيطبع شرطة في وش صاحبه، والكارت ده بيتقري
                  مع صاحب المحل قاعد جنب الأوبس. السطر بيختفي بدل ما يبان ناقص. */}
              {shop.category ? <Row label={t('categoryTitle')} value={categoryText(shop.category)} /> : null}
              <Row ltr label={t('walletNumber')} value={shop.wallet_number ?? '—'} />
              <Row label={t('numberLabel')} value={shop.number_confirmed ? t('numberYes') : t('numberNo')} />
              {shop.number_confirmed ? <Row label={t('numberProvenBy')} value={provenText(shop)} /> : null}
              {blocked ? <Note tone="danger">{t('missingForApprove').replace('{items}', missing.join(' · '))}</Note> : null}
              <ReviewDocs
                docs={shopDocs}
                required={shop.required ?? SHOP_DOCS.map((d) => d.kind)}
                labels={labels}
                onChanged={load}
              />
              {/* اسم المحل ورقمه فوق الأزرار مباشرة: الكارت طويل، والأزرار
                  كلها في نفس المكان في كل كارت، فالأوبس اللي بيوافق بسرعة
                  كان ممكن يدوس على كارت تاني من غير ما ياخد باله. */}
              <View style={{ borderTopWidth: 1, borderTopColor: color.line, paddingTop: 10, marginTop: 4 }}>
                <P style={[text, { fontWeight: '800', fontSize: 13 }]}>
                  {`القرار على «${shop.name}» · ${shop.owner_phone ?? shop.phone ?? '—'}`}
                </P>
              </View>
              {/* قاعدة صاحب المشروع على كارت المحل: القبول والرفض للمستندات
                  فاضلين زوج واحد، وبعدهم خطوة واحدة ظاهرة: تأكيد الرقم، وبعدها
                  الموافقة. اللي جاي مكتوب باسمه، والموافقة فاضلة موجودة كثانوي
                  لما الرقم مش متأكد — مش بتتخبى، بس مش بتتنافس. */}
              <P muted style={text}>
                {sequenceLine(shop.review_status === 'approved', shop.number_confirmed)}
              </P>
              <ConfirmAction
              modal
                trigger={shop.number_confirmed ? 'شيل تأكيد الرقم' : 'أكد الرقم'}
                title={
                  shop.number_confirmed
                    ? `هتشيل تأكيد رقم ${shop.name}؟`
                    : `الرقم ${shop.owner_phone ?? shop.phone ?? '—'} ده بتاع ${shop.name}؟`
                }
                lines={[
                  { label: 'المحل', value: shop.name },
                  { label: 'الرقم', value: shop.owner_phone ?? shop.phone ?? '—', ltr: true },
                ]}
                warning={
                  shop.number_confirmed
                    ? 'بعد ما تشيل التأكيد، المحل هيتقفل ومش هيعرف يفتح ولا يستقبل أوردرات لحد ما حد يتصل ويتأكد تاني.'
                    : 'تأكيد الرقم هو اللي بيخلي المحل يقدر يفتح ويستقبل أوردرات. ما تدوسهوش غير بعد ما تتصل وتتكلم مع صاحب المحل.'
                }
                confirmLabel={shop.number_confirmed ? 'شيل التأكيد' : 'أكدت الرقم'}
                kind={shop.number_confirmed ? 'danger' : 'primary'}
                busy={busy === `number:${shop.profile_id}`}
                onConfirm={async () => {
                  await act(`number:${shop.profile_id}`, () =>
                    shop.number_confirmed ? opsConfirmNumber(shop.profile_id, false) : opsConfirmNumberByCall(shop.profile_id),
                  );
                }}
              />
              {shop.review_status === 'approved' ? (
                // محل معتمد أصلاً وظهر في القايمة عشان مستنده لسه معلّق: «وافق»
                // مش مقفول بسبب الرقم ولا بسبب المستند، هو اتعمل خلاص. الزرار
                // الرمادي من غير سبب بيقرا كأنه منع، فبنقول الحقيقة.
                <P style={[text, { fontWeight: '800' }]}>معتمد خلاص — اللي فاضل هو المستند المعلّق فوق.</P>
              ) : (
              <ConfirmAction
              modal
                trigger={t('approve')}
                title={`موافقة على ${shop.name}؟`}
                lines={[
                  { label: 'المحل', value: shop.name },
                  { label: 'صاحب المحل', value: shop.full_name ?? '—' },
                ]}
                warning="بعد الموافقة المحل بيبقى مقبول، ومفيش رجوع عن الموافقة. الفتح نفسه بيتطلب رقم صاحب المحل متأكد."
                confirmLabel="وافق وخليه يظهر"
                note={
                  blocked
                    ? `متقفل: ناقص ${missing.join(' · ')}`
                    : blockers.needsNumber
                      ? 'الرقم مش متأكد — علامة ثقة بس، مش بيمنع الفتح ولا الشغل.'
                      : null
                }
                kind={shop.number_confirmed ? 'ok' : 'secondary'}
                disabled={blocked}
                busy={busy === `review:shop:${shop.id}`}
                onConfirm={async () => {
                  await act(`review:shop:${shop.id}`, () => opsSetReview('shop', shop.id, 'approved', null));
                }}
              />
              )}
              {/* مسارات الخروج مش بتتقفل، ومش بتتنافس على نفس الدوسة: زوج صغير
                  جنب بعض بدل بارين بعرض الكارت، عشان اللي بيقف قصاد القرار
                  يبقى هو الزرار الكبير، والرفض والطلب يفضلوا في متناول الإيد. */}
              <View style={{ flexDirection: 'row-reverse', gap: 8, marginTop: 4 }}>
                <Btn
                  small
                  kind="ghost"
                  style={{ flex: 1 }}
                  label="اطلب المستند"
                  busy={busy === `ask:shop:${shop.id}`}
                  onPress={() => askDocument(`ask:shop:${shop.id}`, 'shop', shop.id, shop.name)}
                />
                {rejectFor === `reject:shop:${shop.id}` ? null : (
                  <Btn
                    small
                    kind="danger"
                    style={{ flex: 1 }}
                    label="ارفض المحل"
                    onPress={() => { setRejectReason(''); setRejectFor(`reject:shop:${shop.id}`); }}
                  />
                )}
              </View>
              {rejectFor === `reject:shop:${shop.id}`
                ? rejectBlock(`reject:shop:${shop.id}`, 'shop', shop.id, shop.name, SHOP_REVIEW_REJECT_REASONS)
                : null}
            </View>
            );
          })}

          {reviewShown.couriers.map((courier) => {
            const required = courierDocs(courier.vehicle_type ?? 'motorcycle');
            const courierDocRows = (courier.documents ?? []) as OpsDoc[];
            const courierDocStates = courierDocRows.map((d) => ({
              kind: d.kind,
              status: d.path === 'declined' ? 'declined' : d.status,
            }));
            const blockers = approveBlockers(required, courierDocStates, courier.number_confirmed);
            // نفس قاعدة المحل: المستندات هي اللي بتمنع، والرقم معلومة على الكارت.
            const blocked = blockers.missingDocs.length > 0;
            const missing = blockers.missingDocs
              .map((kind) => (ar ? required.find((d) => d.kind === kind)?.ar : required.find((d) => d.kind === kind)?.en) ?? kind);
            const labels = Object.fromEntries(required.map((d) => [d.kind, ar ? d.ar : d.en]));
            return (
            <View key={courier.profile_id} style={styles.queueRow}>
              <View style={[dirRow, { alignItems: 'center', gap: 8 }]}>
                <View style={{ flex: 1 }}>
                  <H2 style={text}>{courier.full_name ?? t('courierLabel')}</H2>
                </View>
                <Badge label={ar ? VEHICLES.find((v) => v.id === courier.vehicle_type)?.ar ?? courier.vehicle_type : VEHICLES.find((v) => v.id === courier.vehicle_type)?.en ?? courier.vehicle_type} />
              </View>
              <Row ltr label={t('phoneLabel')} value={courier.owner_phone ?? '—'} />
              <Row label={t('numberLabel')} value={courier.number_confirmed ? t('numberYes') : t('numberNo')} />
              {courier.number_confirmed ? <Row label={t('numberProvenBy')} value={provenText(courier)} /> : null}
              {courier.vehicle_type === 'motorcycle' ? (
                <>
                  <Row label={t('vehicleModel')} value={courier.vehicle_model ?? 'مش مكتوب'} />
                  <Row label="رقم اللوحة" value={plates[courier.profile_id] ?? 'مش مكتوب'} />
                </>
              ) : null}
              {/* سطر واحد بيقول نفس اللي الزرار المعطّل بيقوله، من نفس الحسبة.
                  بنعدّ اللي في القايمة المطلوبة بس: الأصناف القديمة (صورة واحدة
                  للرخصة) لسه ليها صفوف، وكانت بتخلي السطر يقول ١٤ من ١٢. */}
              {/* السطر ده بيسأل سؤال واحد: الواقف فين؟ مش بيسممّي المستندات —
                  ده شغل السطر اللي جنب الزرار. وبيعدّ اللي في القايمة المطلوبة
                  بس، وبالاسم العربي من نفس الخريطة. */}
              <P style={[text, { fontWeight: '700' }]}>
                {(() => {
                  const requiredKinds = new Set(required.map((d) => d.kind));
                  const sent = courierDocRows.filter(
                    (d) => requiredKinds.has(d.kind) && d.path && d.path !== 'declined' && d.status !== 'declined',
                  ).length;
                  const total = required.length;
                  const shown = Math.min(sent, total);
                  return `${shown} من ${total} ${photosWord(total)} · ${courier.number_confirmed ? 'الرقم متأكد' : 'الرقم مش متأكد'}`;
                })()}
              </P>
              {/* «معنديش» لازم يبان في وش الكارت، مش جوه قايمة ١٢ مستند.
                  المراجع مستعجل، واللي بيمنع الموافقة لازم يكون مقروء من بعيد. */}
              {(() => {
                const said = courierDocRows.filter((d) => d.path === 'declined' || d.status === 'declined');
                if (!said.length) return null;
                return (
                  <Note tone="warn">
                    {`المندوب قال «معنديش» على ${said.length} مستند: ${said
                      .map((d) => labels[d.kind] ?? d.kind)
                      .join(' · ')} — مفيش ملف يتفتح، وده اللي بيمنع الموافقة.`}
                  </Note>
                );
              })()}
              <ReviewDocs
                docs={courierDocRows}
                required={courier.required ?? required.map((d) => d.kind)}
                labels={labels}
                vehicle={courier.vehicle_type}
                plate={plates[courier.profile_id] ?? null}
                onChanged={load}
              />
              <View style={{ borderTopWidth: 1, borderTopColor: color.line, paddingTop: 10, marginTop: 4 }}>
                <P style={[text, { fontWeight: '800', fontSize: 13 }]}>
                  {`القرار على «${courier.full_name ?? t('courierLabel')}» · ${courier.owner_phone ?? '—'}`}
                </P>
              </View>
              <ConfirmAction
              modal
                trigger={courier.number_confirmed ? 'شيل تأكيد الرقم' : 'أكد الرقم'}
                title={
                  courier.number_confirmed
                    ? `هتشيل تأكيد رقم ${courier.full_name ?? t('courierLabel')}؟`
                    : `الرقم ${courier.owner_phone ?? '—'} ده بتاع ${courier.full_name ?? t('courierLabel')}؟`
                }
                lines={[
                  { label: 'المندوب', value: courier.full_name ?? t('courierLabel') },
                  { label: 'الرقم', value: courier.owner_phone ?? '—', ltr: true },
                ]}
                warning={
                  courier.number_confirmed
                    ? 'بعد ما تشيل التأكيد، رقمه بيرجع مش متأكد. الموافقة تفضل ممكنة، بس رقمه مش متأكد لحد ما حد يتصل تاني.'
                    : 'تأكيد الرقم مش شرط للموافقة، بس ما تدوسهوش غير بعد ما تتصل وتتكلم معاه.'
                }
                confirmLabel={courier.number_confirmed ? 'شيل التأكيد' : 'أكدت الرقم'}
                kind={courier.number_confirmed ? 'danger' : 'primary'}
                busy={busy === `number:${courier.profile_id}`}
                onConfirm={async () => {
                  await act(`number:${courier.profile_id}`, () =>
                    courier.number_confirmed
                      ? opsConfirmNumber(courier.profile_id, false)
                      : opsConfirmNumberByCall(courier.profile_id),
                  );
                }}
              />
              {courier.review_status === 'approved' ? (
                <P style={[text, { fontWeight: '800' }]}>معتمد خلاص — اللي فاضل هو المستند المعلّق فوق.</P>
              ) : (
              <ConfirmAction
              modal
                trigger={t('approve')}
                title={`موافقة على ${courier.full_name ?? t('courierLabel')}؟`}
                lines={[{ label: 'المندوب', value: courier.full_name ?? t('courierLabel') }]}
                warning="بعد الموافقة المندوب يشتغل وياخد سلات، ومفيش رجوع عن الموافقة."
                confirmLabel="وافق وخليه يشتغل"
                kind="ok"
                disabled={blocked}
                note={
                  blocked
                    ? (() => {
                        // سطر المتقفل بيقول المستندات الناقصة بس، عشان السبب
                        // يبقى حاجة الأوبس يقدر يعملها دلوقتي.
                        const docs = blockers.missingDocs;
                        const label = (kind: string) => (ar ? required.find((d) => d.kind === kind)?.ar : required.find((d) => d.kind === kind)?.en) ?? kind;
                        const parts: string[] = [];
                        if (docs.length > 0) parts.push(docs.length === 1 ? `ناقص ${label(docs[0])}` : `ناقص ${label(docs[0])} و${docs.length - 1} كمان`);
                        return `متقفل: ${parts.join(' · ')}`;
                      })()
                    : blockers.needsNumber
                      ? 'الرقم مش متأكد — مش بيمنع الموافقة، بيتأكد بعدين.'
                      : null
                }
                busy={busy === `review:courier:${courier.profile_id}`}
                onConfirm={async () => {
                  await act(`review:courier:${courier.profile_id}`, () =>
                    opsSetReview('courier', courier.profile_id, 'approved', null),
                  );
                }}
              />
              )}
              {/* نفس الشكل على كارت المندوب: زوج صغير، مش بارين. */}
              <View style={{ flexDirection: 'row-reverse', gap: 8, marginTop: 4 }}>
                <Btn
                  small
                  kind="ghost"
                  style={{ flex: 1 }}
                  label="اطلب المستند"
                  busy={busy === `ask:courier:${courier.profile_id}`}
                  onPress={() =>
                    askDocument(
                      `ask:courier:${courier.profile_id}`,
                      'courier',
                      courier.profile_id,
                      courier.full_name ?? t('courierLabel'),
                    )
                  }
                />
                {rejectFor === `reject:courier:${courier.profile_id}` ? null : (
                  <Btn
                    small
                    kind="danger"
                    style={{ flex: 1 }}
                    label="ارفض المندوب"
                    onPress={() => { setRejectReason(''); setRejectFor(`reject:courier:${courier.profile_id}`); }}
                  />
                )}
              </View>
              {rejectFor === `reject:courier:${courier.profile_id}`
                ? rejectBlock(
                    `reject:courier:${courier.profile_id}`,
                    'courier',
                    courier.profile_id,
                    courier.full_name ?? t('courierLabel'),
                    COURIER_REVIEW_REJECT_REASONS,
                  )
                : null}
            </View>
            );
          })}

          {reviewShown.resets.map((reset) => (
            <View key={reset.phone} style={styles.queueRow}>
              <View style={[dirRow, { alignItems: 'center', gap: 8 }]}>
                <View style={{ flex: 1 }}>
                  <Row ltr label={t('passwordResetLabel')} value={reset.phone} />
                </View>
                {reset.count > 1 ? <Badge label={t('resetTimes', { n: String(reset.count) })} tone="warn" /> : null}
              </View>
              <Btn
                small
                kind="ghost"
                label={t('resetDone')}
                busy={busy === `reset:${reset.phone}`}
                onPress={() => act(`reset:${reset.phone}`, () => opsResolveResets(reset.phone))}
              />
            </View>
          ))}
        </Card>
      ) : null}

      {/* الفلوس في كارت لوحدها، من غير عدّادات ولا زرار تحديث جواه. */}
      <View style={styles.gap} />
      <H2 style={[text, styles.sectionHead]}>{t('moneyTitle')}</H2>
      <Card>
        <Row label={t('cashWithCouriers')} value={egp(board.money.cash_in_hand_cents)} />
        <Row label={t('courierEarningsToday')} value={egp(board.money.earnings_today_cents)} />
      </Card>

      <View style={styles.gap} />
      {focus === null ? (() => {
        const working = couriersShown.filter((courier) => roster[courier.profile_id]?.approved === true);
        return (
          <>
      <H2 style={[text, styles.sectionHead]}>{`${t('couriersTitle')} · ${working.length}`}</H2>
      <P muted style={text}>المناديب اللي اتقبلوا بس. اللي لسه في المراجعة في كارت «مستني قرارك» فوق.</P>
      {working.length === 0 ? (
        <P muted style={text}>{t('noCourierAccount')}</P>
      ) : (
        <View style={styles.grid}>
        {working.map((courier) => (
          <Card key={courier.profile_id} style={styles.gridItem}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <H2>{courier.name}</H2>
              <Badge label={t(courier.is_available ? 'online' : 'offline')} tone={courier.is_available ? 'ok' : 'danger'} />
            </View>
            <Row label={t('stopsLabel')} value={t('stopsLine', { a: String(courier.active_stops), b: String(courier.capacity_stops) })} />
            <Row
              label={courier.cash_in_hand_cents > 0 ? 'المنصة عليها له' : courier.cash_in_hand_cents < 0 ? 'معاه كاش للمنصة' : 'حسابه مظبوط'}
              value={egp(Math.abs(courier.cash_in_hand_cents))}
            />
            <Row label={t('deliveredToday')} value={String(courier.deliveries_today)} />
            <Row
              label={t('ratingLabel')}
              value={
                (roster[courier.profile_id]?.ratingCount ?? 0) > 0
                  ? String(roster[courier.profile_id]?.ratingAvg ?? '—')
                  : '—'
              }
            />
            {(debt[courier.profile_id] ?? 0) > 0 ? (
              <ConfirmAction
              modal
                trigger={t('reimburseCancelled', { amount: egp(debt[courier.profile_id] ?? 0) })}
                title={`تعويض ${egp(debt[courier.profile_id] ?? 0)} لـ${courier.name}؟`}
                lines={[
                  { label: 'المندوب', value: courier.name },
                  { label: 'المبلغ', value: egp(debt[courier.profile_id] ?? 0) },
                ]}
                warning="ده مبلغ بيتحرك للمندوب على أوردر اتلغى وهو ماسكه، ومفيش رجوع عنه."
                confirmLabel="حوّل التعويض"
                kind="ok"
                busy={busy === `reimburse:${courier.profile_id}`}
                onConfirm={async () => {
                  await act(`reimburse:${courier.profile_id}`, async () => { await opsReimburseCancelled(courier.profile_id); });
                }}
              />
            ) : null}
          </Card>
        ))}
        </View>
      )}
          </>
        );
      })() : null}

      <View style={styles.gap} />
      <H2 style={[text, styles.sectionHead]}>{`${t('shopsTitle')} · ${board.shops.filter((shop) => !pendingShopIds.has(shop.shop_id)).length}`}</H2>
      <P muted style={text}>المحلات اللي اتقبلت بس. اللي لسه في المراجعة في كارت «مستني قرارك» فوق.</P>
      <View style={styles.grid}>
      {board.shops.filter((shop) => !pendingShopIds.has(shop.shop_id)).map((shop) => (
        <Card key={shop.shop_id} style={styles.gridItem}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <H2>{shop.name}</H2>
            <Badge label={t(shop.is_open ? 'open' : 'closed')} tone={shop.is_open ? 'ok' : 'danger'} />
          </View>
          <Row label={t('ordersInProgress')} value={String(shop.waiting_orders)} />
          {/* إقفال محل عليه أوردرات شغالة مش زي إقفال محل فاضي: الشيت بيقول
              العدد قبل ما تدوس، عشان محدش يقفل محل وهو شايل شغل. */}
          <ConfirmAction
              modal
            trigger={t(shop.is_open ? 'closeShop' : 'openShop')}
            title={`${t(shop.is_open ? 'closeShop' : 'openShop')} — ${shop.name}؟`}
            lines={[
              { label: 'المحل', value: shop.name },
              { label: t('ordersInProgress'), value: String(shop.waiting_orders) },
            ]}
            warning={
              shop.is_open && shop.waiting_orders > 0
                ? `المحل عليه ${shop.waiting_orders} أوردر لسه ماشي. الإقفال مش بيلغيهم، بس المحل مش هياخد أوردر جديد لحد ما تفتحه تاني.`
                : undefined
            }
            confirmLabel={t(shop.is_open ? 'closeShop' : 'openShop')}
            kind={shop.is_open ? 'danger' : 'ok'}
            busy={busy === `shop:${shop.shop_id}`}
            onConfirm={async () => {
              await act(`shop:${shop.shop_id}`, () => opsSetShopOpen(shop.shop_id, !shop.is_open));
            }}
          />
        </Card>
      ))}
      </View>

      <BiometricSetting />
      <Btn label={t('signOut')} kind="ghost" onPress={() => signOut()} />
      </View>
          <VersionFoot />
    </Screen>
  );
}

const styles = StyleSheet.create({
  /** عنوان قسم بره كارت: كان ملزوق في الخط اللي تحته، فبقى ليه 8px فاصل زي اللي جوه الكروت. */
  sectionHead: { marginBottom: 8 },
  /** عنوان كارت الأرقام وجنبه ⓘ: مسافة واحدة بينهم، والشرح ما بيزقش الشغل. */
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hdrBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The board is a desk screen as well as a phone screen: keep it centred and
  // let the cards reflow into columns instead of stretching edge to edge.
  page: { width: '100%', maxWidth: 1040, alignSelf: 'center' },
  queueRow: { gap: 6, borderTopWidth: 1, borderTopColor: color.line, paddingTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  testChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
    alignSelf: 'center',
  },
  testChipText: { fontSize: 11.5, fontWeight: '700', color: color.muted },
  testChipValue: { fontSize: 12.5, fontWeight: '800', color: color.ink },
  gap: { height: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' },
  gridItem: { flexGrow: 1, flexBasis: 320, maxWidth: 520 },
});
