import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { Btn, Card, Field, H1, H2, Loading, Note, P, Row, Screen, Tap } from '../../src/components/ui';
import { color } from '../../src/design/tokens';
import { readableDbError } from '../../src/lib/messages';
import { useAuth } from '../../src/lib/auth';
import { supabase } from '../../src/lib/supabase';

type Group = 'shop' | 'courier' | 'customer' | 'captain' | 'ops' | 'general';

type Article = { slug: string; category: Group; question: string; answer: string; section_title?: string | null; number?: string | null; sort?: number | null };

/**
 * The library has 102 written answers. Nobody should have to guess a word to
 * find one, so every role gets its questions under a few plain headings. Slugs
 * that are not listed here still show, under "أسئلة تانية", so nothing is lost.
 */
const SHELVES: Record<Group, { title: string; slugs: string[] }[]> = {
  shop: [
    { title: 'الفلوس والدفع', slugs: ['shop-get-paid','shop-cash-who-pays-shop','shop-wallet-order-flow','shop-confirm-transfer','shop-no-wallet-number','shop-cash-not-received','shop-refund','shop-invoice','shop-commission','shop-zero-commission','shop-cash-basket-limit','shop-inventory','shop-cashier-sale','shop-today-money','shop-home-counters'] },
    { title: 'المنيو والأسعار', slugs: ['shop-add-products','shop-add-photo','shop-edit-product','shop-hide-vs-delete','shop-out-of-stock','shop-toggle-available','shop-price-while-order','shop-product-prep-override','shop-no-menu-import','shop-offer-price','shop-product-photo-optional'] },
    { title: 'الأوردرات', slugs: ['shop-accept-order','shop-reject-order','shop-order-late-accept','shop-prep-time','shop-first-order','shop-no-notification','shop-three-shops','shop-no-courier','shop-order-cancelled','shop-customer-chat'] },
    { title: 'المحل والظهور', slugs: ['shop-not-showing','shop-zone','shop-hours','shop-staff','shop-advertise','shop-rating','shop-two-branches','shop-close','shop-documents','shop-keep-alive','shop-close-temporarily','shop-logo-link','shop-what-customer-sees','shop-shop-type','shop-video'] }
  ],
  courier: [
    { title: 'الفلوس', slugs: ['courier-pay','courier-cash-shops','courier-cash-open','courier-cash-short','courier-fee-at-handover','courier-wallet-order','courier-cancelled-after-paid','courier-record-fee','courier-cash-to-shops','courier-refund-not-yours','courier-captain-cut','courier-payout-meaning'] },
    { title: 'الشغل والسلات', slugs: ['courier-keep-alive','courier-always-location','courier-take-order','courier-capacity','courier-capacity-real','courier-no-orders','courier-basket-two-shops','courier-where','courier-stops-order','courier-availability','courier-basket-gone','courier-maps'] },
    { title: 'مع العميل والمحل', slugs: ['courier-customer-absent','courier-wrong-address','courier-code-wrong','courier-delivery-code','courier-shop-slow','courier-late','courier-buy-for-me','courier-parcel'] },
    { title: 'الحساب والتقييم', slugs: ['courier-rating','courier-bike','courier-also-customer','courier-no-notifications','courier-documents','courier-verify-phone'] }
  ],
  customer: [
    { title: 'الأوردر', slugs: ['customer-how-order','customer-multi-shop','customer-parcel','customer-buy-for-me','customer-order-placed-now','customer-track','customer-cancel','customer-change-address','customer-late','customer-no-courier-cancelled','customer-shop-rejected','customer-total-changed','customer-order-chat','customer-courier-cant-find','customer-add-item-after-order','customer-remove-from-basket','customer-shop-closed','customer-notification-prompt'] },
    { title: 'الفلوس', slugs: ['customer-payment','customer-wallet','customer-transfer-steps','customer-transfer-proof','customer-delivery-fee','customer-delivery-price','customer-cash-cap-limit','customer-coupon','customer-refund','customer-offers','customer-invoice','customer-transfer-not-received'] },
    { title: 'لو حاجة غلط', slugs: ['customer-wrong-order','customer-missing-item','customer-cold','customer-hidden-item','customer-item-prep','customer-complain-shop','customer-search'] },
    { title: 'الحساب والعنوان', slugs: ['customer-saved-addresses','customer-area','customer-verify-phone','customer-forgot-password','customer-delete-account','customer-code-handover','customer-rate','customer-no-notifications','customer-app-closed-background','customer-forgot-recovery-code','customer-recovery-locked','customer-number-not-registered','customer-biometric-lock','customer-delete-with-open-order','customer-cancel-deletion','customer-change-name-number'] }
  ],
  captain: [
    { title: 'الأسطول', slugs: ['captain-add-courier','captain-remove-courier'] },
    { title: 'الفلوس', slugs: ['captain-my-percent','captain-how-paid','captain-platform-share'] },
    { title: 'الحساب', slugs: ['captain-numbers-meaning'] }
  ],
  ops: [
    { title: 'لوحة التشغيل', slugs: ['ops-today','ops-reports','ops-account-creation'] },
    { title: 'الطلبات', slugs: ['ops-assign-courier','ops-cancel-after-pickup'] },
    { title: 'الفلوس', slugs: ['ops-money'] },
    { title: 'الناس', slugs: ['ops-courier-applications','ops-couriers','ops-delete-requests','ops-ratings','ops-fleets'] },
    { title: 'التشغيل', slugs: ['ops-zones','ops-rates','ops-subscriptions','ops-ads'] },
    { title: 'التواصل', slugs: ['ops-whatsapp','ops-feedback'] }
  ],
  general: [
    { title: 'عن زيو دليفري', slugs: ['general-who-are-you','general-fees','general-hours-live','general-app-download','general-english','general-scam','general-app-stuck'] },
    { title: 'كلام وتواصل', slugs: ['general-greeting','general-thanks','general-angry','general-voice-note','general-complaint-courier','general-human','support-human','join-shop','join-courier'] }
  ]
};

const GROUP_LABEL: Record<Group, string> = {
  shop: 'محل',
  courier: 'مندوب',
  customer: 'عميل',
  captain: 'قائد أسطول',
  ops: 'الإدارة',
  general: 'عام',
};

type Answer = {
  source: 'article' | 'article_weak' | 'bank' | 'handover' | 'empty';
  text?: string;
  question?: string;
  answer?: string;
  handoff?: boolean;
};

export default function Help() {
  const [facebook, setFacebook] = useState<string | null>(null);
  const [facebookFailed, setFacebookFailed] = useState(false);

  async function openFacebook() {
    if (!facebook) return;
    setFacebookFailed(false);
    try {
      await Linking.openURL(facebook);
    } catch {
      setFacebookFailed(true);
    }
  }
  const [error, setError] = useState<string | null>(null);

  const { profile } = useAuth();
  const [group, setGroup] = useState<Group | null>(null);
  const [articles, setArticles] = useState<Article[]>([]);
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  // لينك من شاشة فيها مشكلة: /help?slug=customer-late بيفتح الإجابة نفسها فوق،
  // مش المكتبة كلها. قبل كده كان بيفتح الصفحة من أولها والسؤال مدفون تحت.
  const params = useLocalSearchParams<{ slug?: string }>();
  const wantedSlug = params.slug ? String(params.slug) : null;

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('help_articles')
        .select('slug, category, question, answer, section_title, number, sort')
        .eq('is_active', true)
        .order('sort');
      setArticles((data as Article[]) ?? []);
    })();
  }, []);

  useEffect(() => {
    if (group) return;
    const role = profile?.role;
    const known: Group[] = ['shop', 'courier', 'customer', 'captain', 'ops'];
    setGroup(role && (known as string[]).includes(role) ? (role as Group) : 'general');
  }, [profile, group]);

  // بلوك الأسئلة السريعة هو الصفوف اللي من غير رقم واللي جاية قبل أول قسم مرقّم،
  // وعنوانه بيتقرا من الصفوف نفسها. قبل كده كان العنوان مكتوب في الشاشة، فأي
  // تغيير في الجدول كان بيسيب البلوك يقول القديم — مصدرين للحقيقة في نفس الشاشة.
  const quick = useMemo(() => {
    const numbered = articles
      .filter((article) => article.number != null)
      .map((article) => article.sort ?? Number.MAX_SAFE_INTEGER);
    const firstNumbered = numbered.length > 0 ? Math.min(...numbered) : Number.MAX_SAFE_INTEGER;
    return articles.filter(
      (article) => article.number == null && (article.sort ?? Number.MAX_SAFE_INTEGER) < firstNumbered,
    );
  }, [articles]);

  const quickTitle = useMemo(() => {
    const found = quick.find((article) => (article.section_title ?? '').trim().length > 0);
    return (found?.section_title ?? '').trim();
  }, [quick]);

  const quickSlugs = useMemo(() => new Set(quick.map((article) => article.slug)), [quick]);

  const shelves = useMemo(() => {
    if (!group) return [];
    // بلوك الأسئلة السريعة ليه مكانه فوق، فمش بيتكرر في الرفوف.
    const mine = articles.filter(
      (article) => article.category === group && !quickSlugs.has(article.slug),
    );
    const bySlug = new Map(mine.map((article) => [article.slug, article]));

    // المجموعة المرقّمة هي اللي بنعتمد عليها، وكل صف فيها جايب اسم قسمه من
    // المستند نفسه (section_title). الرفوف بتتبني منه بترتيب sort، يعني ترتيب
    // المستند، بدل قايمة slugs مكتوبة بالإيد بتتقادم وتسيب صفوف قديمة فوق.
    const numbered = mine.filter((article) => (article.section_title ?? '').trim().length > 0);
    if (numbered.length > 0) {
      const order: string[] = [];
      const buckets = new Map<string, Article[]>();
      for (const article of numbered) {
        const title = String(article.section_title).trim();
        if (!buckets.has(title)) {
          buckets.set(title, []);
          order.push(title);
        }
        (buckets.get(title) as Article[]).push(article);
      }
      const out = order.map((title) => ({ title, items: buckets.get(title) as Article[] }));
      const leftovers = mine.filter((article) => (article.section_title ?? '').trim().length === 0);
      if (leftovers.length > 0) out.push({ title: 'أسئلة تانية', items: leftovers });
      return out;
    }

    // احتياطي: لو الداتا رجعت للمجموعة القديمة اللي مفيهاش قسم، نرجع للأرفف
    // المكتوبة بالإيد عشان الشاشة ما تفضلش فاضية.
    const listed = new Set(SHELVES[group].flatMap((shelf) => shelf.slugs));
    const shelvesOut = SHELVES[group]
      .map((shelf) => ({ title: shelf.title, items: shelf.slugs.map((slug) => bySlug.get(slug)).filter(Boolean) as Article[] }))
      .filter((shelf) => shelf.items.length > 0);
    const rest = mine.filter((article) => !listed.has(article.slug));
    if (rest.length > 0) shelvesOut.push({ title: 'أسئلة تانية', items: rest });
    return shelvesOut;
  }, [articles, group, quickSlugs]);

  const focused = wantedSlug ? articles.find((article) => article.slug === wantedSlug) ?? null : null;

  const [q, setQ] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { data, error: rpcError } = await supabase.rpc('support_contact', { p_name: null, p_role: null });
        if (rpcError) throw rpcError;
        setFacebook(((data as any)?.facebook as string) ?? null);
      } catch (caught: any) {
        setError(readableDbError(caught?.message ?? 'مش قادر أحممّل صفحة المساعدة'));
      }
    })();
  }, []);

  async function search() {
    const text = q.trim();
    if (!text) return;
    setBusy(true);
    setSearchError(null);
    setAnswer(null);
    try {
      const { data, error: rpcError } = await supabase.rpc('help_answer', { p_text: text });
      if (rpcError) throw rpcError;
      setAnswer(data as any);
      setAsked(text);
    } catch (caught: any) {
      setSearchError(readableDbError(caught?.message ?? 'مش قادر أدوّر دلوقتي'));
    } finally {
      setBusy(false);
    }
  }

  const talkToOps = (
    <Card>
      <H2>مفيش إجابة مكتوبة للسؤال ده</H2>
      <P muted>مش هنخممّن عليك. ابعت سؤالك للإدارة على واتساب وهنرد عليك.</P>
      <Btn label="كلّم الإدارة على واتساب" onPress={() => router.push('/support' as any)} />
    </Card>
  );

  return (
    <Screen>
      <Btn label="رجوع" kind="ghost" small onPress={() => router.back()} />
      <H1>المساعدة</H1>
      {error ? <Note tone="danger">{error}</Note> : null}

      {focused ? (
        <Card>
          <H2>{focused.question}</H2>
          <P style={{ lineHeight: 25 }}>{focused.answer}</P>
          <Btn label="شوف كل الأسئلة" kind="ghost" small onPress={() => router.replace('/help' as never)} />
        </Card>
      ) : null}

      <Card>
        <H2>أسئلة الناس بتسألها</H2>
        <P muted>اختار اللي يشبه حالتك، والإجابة هتفتح تحت السؤال.</P>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(Object.keys(GROUP_LABEL) as Group[])
            // الإدارة داخلية: ما تظهرش لحد غير فريق التشغيل.
            .filter((key) => key !== 'ops' || profile?.role === 'ops')
            .map((key) => (
            <Btn
              key={key}
              label={GROUP_LABEL[key]}
              small
              kind={group === key ? 'primary' : 'ghost'}
              onPress={() => {
                setGroup(key);
                setOpenSlug(null);
              }}
            />
          ))}
        </View>
        {shelves.map((shelf) => (
          <View key={shelf.title} style={{ gap: 4 }}>
            <H2 style={{ fontSize: 15, marginTop: 14 }}>{shelf.title}</H2>
            {shelf.items.map((article) => (
              <Pressable key={article.slug} onPress={() => setOpenSlug(openSlug === article.slug ? null : article.slug)}>
                <View
                  style={{
                    borderTopWidth: 1,
                    borderTopColor: color.line,
                    paddingVertical: 11,
                    gap: 8,
                  }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                    <P style={{ flex: 1, fontWeight: '600' }}>{article.question}</P>
                    <P muted style={{ fontSize: 16 }}>
                      {openSlug === article.slug ? '−' : '+'}
                    </P>
                  </View>
                  {openSlug === article.slug ? <P style={{ lineHeight: 25 }}>{article.answer}</P> : null}
                </View>
              </Pressable>
            ))}
          </View>
        ))}
        {shelves.length === 0 ? <P muted>بنجهّز الأسئلة، جرّب تحديث الصفحة.</P> : null}
      </Card>

      <Card>
        <H2>دوّر على سؤالك</H2>
        <P muted>اكتب سؤالك بالعامية زي ما هتقوله، وهنقولك الإجابة لو عندنا واحدة.</P>
        <Field
          label="سؤالك"
          value={q}
          onChangeText={setQ}
          placeholder="مثال: الأوردر متأخر"
          returnKeyType="search"
          onSubmitEditing={search}
        />
        <Btn label="دوّر" onPress={search} busy={busy} disabled={!q.trim()} />
      </Card>

      {busy ? <Loading label="بندوّر" /> : null}
      {searchError ? (
        <>
          <Note tone="danger">{searchError}</Note>
          <Card>
            <H2>مش قادر أدوّر دلوقتي</H2>
            <P muted>ابعت سؤالك للإدارة على واتساب وهنرد عليك.</P>
            <Btn label="كلّم الإدارة على واتساب" onPress={() => router.push('/support' as any)} />
          </Card>
        </>
      ) : null}

      {answer && (answer.source === 'article' || answer.source === 'article_weak') && answer.answer ? (
        <Card>
          <H2>{answer.question ?? asked ?? ''}</H2>
          <P>{answer.answer}</P>
        </Card>
      ) : null}

      {answer && answer.source === 'bank' && answer.text ? (
        <Card>
          <H2>إجابة سريعة</H2>
          <P>{answer.text}</P>
          {answer.handoff ? (
            <Btn label="كلّم الإدارة على واتساب" kind="ghost" onPress={() => router.push('/support' as any)} />
          ) : null}
        </Card>
      ) : null}

      {answer && answer.source === 'handover' ? talkToOps : null}

      <Card>
        <H2>كلم الإدارة</H2>
        <P muted>لو عندك مشكلة في حسابك أو في أوردر، ابعتلنا على واتساب وهنرد عليك.</P>
        <Btn label="تواصل مع الإدارة" onPress={() => router.push('/support' as any)} />
      </Card>

      <Card>
        <H2>صفحتنا على فيسبوك</H2>
        <P muted>آخر الأخبار والعروض وتحديثات التطبيق.</P>
        <Btn
          label="افتح صفحة فيسبوك"
          kind="secondary"
          disabled={!facebook}
          onPress={openFacebook}
        />
        {!facebook ? <P muted>لينك الصفحة مش متسجل عندنا لسه، جرّب بعدين أو كلم الإدارة.</P> : null}
        {facebookFailed ? <Note tone="danger">مش قادر أفتح فيسبوك من هنا. جرّب من المتصفح.</Note> : null}
      </Card>

      <Card>
        <H2>الخصوصية والشروط</H2>
        <View style={{ gap: 8 }}>
          <Tap onPress={() => router.push('/privacy' as never)}>
            <P style={{ color: color.primary }}>سياسة الخصوصية</P>
          </Tap>
          <Tap onPress={() => router.push('/terms' as never)}>
            <P style={{ color: color.primary }}>الشروط والأحكام</P>
          </Tap>
          <Tap onPress={() => router.push('/delete-account' as never)}>
            <P style={{ color: color.primary }}>حذف الحساب والبيانات</P>
          </Tap>
        </View>
      </Card>

      {/* العنوان والصفوف الاتنين بيتقروا من نفس الجدول، فمفيش نص مكتوب هنا
          يقدر يفضل يقول حاجة الجدول غيّرها. */}
      {quick.length > 0 ? (
        <Card>
          {quickTitle ? <H2>{quickTitle}</H2> : null}
          {quick.map((article) => (
            <Row key={article.slug} label={article.question} value={article.answer} />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
