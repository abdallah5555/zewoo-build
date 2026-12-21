import { useCallback, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { Badge, Btn, Card, Field, H1, H2, Loading, Note, P, Screen } from '../../src/components/ui';
import { Text } from '../../src/components/Text';
import { color } from '../../src/design/tokens';
import { egp } from '../../src/lib/format';
import { readableDbError } from '../../src/lib/messages';
import { distributorAddAssistant, distributorMyPanel, distributorTeamList, joinInviteText, joinLink, type DistributorPanel, type TeamMember } from '../../src/lib/distributors';

/**
 * لوحة الموزّع: ناسه بالاسم، وأوردراتهم، ومستحقه من نصيبنا — مش من إجمالي
 * الأوردر. الأرقام كلها من `distributor_my_panel`، والشاشة مش بتحسب حاجة بنفسها.
 */
export default function DistributorPanelScreen() {
  const [panel, setPanel] = useState<DistributorPanel | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assistantPhone, setAssistantPhone] = useState('');
  const [assistantNote, setAssistantNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [flags, setFlags] = useState({ orders: true, shops: false, approveShops: false, couriers: false, money: false });

  const load = useCallback(async () => {
    try {
      setError(null);
      const [p, t] = await Promise.all([distributorMyPanel(), distributorTeamList().catch(() => [] as TeamMember[])]);
      setPanel(p);
      setTeam(t);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function addAssistant() {
    const phone = assistantPhone.trim();
    if (phone.replace(/[^0-9]/g, '').length < 10) {
      setAssistantNote('اكتب رقم موبايل صحيح بالكامل.');
      return;
    }
    setSaving(true);
    setAssistantNote(null);
    try {
      await distributorAddAssistant(phone, flags);
      setAssistantPhone('');
      setAssistantNote('اتضاف، وبقى يشوف اللي علّمت عليه بس.');
      await load();
    } catch (caught) {
      setAssistantNote(readableDbError((caught as Error).message));
    } finally {
      setSaving(false);
    }
  }

  /** النسخ على الويب بس — على التطبيق مفيش clipboard، فزرار الإرسال لوحده. */
  const canCopy = Platform.OS === 'web';

  async function copyText(value: string) {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        setLinkCopied(true);
        setTimeout(() => setLinkCopied(false), 2000);
      }
    } catch {
      setLinkCopied(false);
    }
  }

  /**
   * زرار واحد يبعت اللينك بنفس الرسالة الجاهزة بتاعة الأوبس: على الموبايل
   * شيت المشاركة (واتساب وغيره)، وعلى الويب شير المتصفح أو واتساب بالنص جاهز.
   * الموزّع مش بيكتب الصيغة بإيده ولا بيفكر فيها.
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

  if (loading) return <Screen><Loading /></Screen>;

  const earnings = panel?.earnings;

  return (
    <Screen>
      <H1>لوحة الموزّع</H1>

      {error ? (
        <Note tone="danger">{error}</Note>
      ) : null}

      {!panel ? (
        <Card>
          <P>الشاشة دي للموزّعين بس. لو انت موزّع ووصلت هنا، كلّم الدعم.</P>
          <Btn label="رجوع" kind="secondary" onPress={() => router.back()} />
        </Card>
      ) : (
        <>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: color.ink }}>
                  {panel.display_name?.trim() || 'موزّع زيو'}
                </Text>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.muted }}>كودك جوه التطبيق — تحت</Text>
              </View>
              <Badge label={earnings?.payable ? 'الدفع شغال' : 'يبدأ ١ مارس'} tone={earnings?.payable ? 'ok' : 'warn'} />
            </View>
          </Card>

          {/* كودك ولينك الدعوة: الموزّع بيبعتها بنفسه لناسه من غير ما يعدّي
              على الأوبس. اللينك ظاهر كامل، والزرار بيبعته بنفس الرسالة الجاهزة. */}
          <H2>كودك ولينك الدعوة</H2>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>كودك</Text>
              <Text selectable style={{ fontSize: 20, fontWeight: '800', color: color.ink, fontFamily: 'monospace' }}>
                {panel.code}
              </Text>
            </View>
            <Text selectable style={{ fontSize: 12.5, fontWeight: '700', color: color.ink, fontFamily: 'monospace' }}>
              {joinLink(panel.code)}
            </Text>
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.faint, lineHeight: 19 }}>
              أي حد يفتح اللينك ده ويسجل بالكود {panel.code} يتحسب لك انت — مش محتاج يعدي على حد.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {canCopy ? (
                <Btn label={linkCopied ? 'اتنسخ' : 'انسخ اللينك'} kind="secondary" small onPress={() => copyText(joinLink(panel.code))} />
              ) : null}
              <Btn label="ابعته على واتساب" small onPress={() => shareLink(panel.code)} />
            </View>
          </Card>

          <H2>فلوسك</H2>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>نصيبنا من أوردرات ناسك</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{egp(earnings?.platform_share_cents ?? 0)}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>نصيبك انت</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{egp(earnings?.earned_cents ?? 0)}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>اتدفعلك</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: color.ink }}>{egp(earnings?.paid_cents ?? 0)}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>الباقي ليك</Text>
              <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>{egp(earnings?.due_cents ?? 0)}</Text>
            </View>
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.faint, lineHeight: 19 }}>
              نصيبك بيتحسب من نصيبنا على الأوردر (١٠٪ من المشوار + ١٠٪ من أكل البيتي)، مش من إجمالي الأوردر.
              {earnings?.payable ? '' : ' قبل ١ مارس نصيبنا صفر، فمستحقك صفر وده طبيعي.'}
            </Text>
          </Card>

          <H2>الناس اللي جبتهم</H2>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.muted }}>اتسلّم</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: color.ink }}>{panel.orders.delivered}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.muted }}>اتلغي</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: color.ink }}>{panel.orders.cancelled}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.muted }}>قيمة الأوردرات</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: color.ink }}>{egp(panel.orders.gmv_cents)}</Text>
            </View>
            {panel.people.length === 0 ? (
              <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.faint }}>لسه محدش دخل بكودك.</Text>
            ) : (
              panel.people.map((person) => (
                <View key={person.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: color.ink }} numberOfLines={1}>
                      {person.name?.trim() || 'من غير اسم'}
                    </Text>
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted }} numberOfLines={1}>
                      {person.phone ?? ''} · {person.role ?? ''}
                    </Text>
                  </View>
                  {person.is_test ? <Badge label="تجربة" tone="warn" /> : null}
                </View>
              ))
            )}
          </Card>

          {team.length > 0 ? (
            <>
              <H2>مساعدينك</H2>
              <Card>
                {team.map((member) => (
                  <View key={member.profile_id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '700', color: color.ink }} numberOfLines={1}>
                        {member.name?.trim() || member.phone || 'مساعد'}
                      </Text>
                      <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.muted }}>
                        {[
                          member.can_view_orders ? 'أوردرات' : null,
                          member.can_view_shops ? 'محلات' : null,
                          member.can_view_couriers ? 'مناديب' : null,
                          member.can_view_money ? 'فلوس' : null,
                        ].filter(Boolean).join(' · ') || 'مفيش صلاحيات'}
                      </Text>
                    </View>
                    <Badge label={member.is_assistant ? 'مساعد' : 'موزّع'} tone="ok" />
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          <H2>ضيف مساعد برقمه</H2>
          <Card>
            <Field label="رقم موبايل المساعد" value={assistantPhone} onChangeText={setAssistantPhone} keyboardType="phone-pad" placeholder="01xxxxxxxxx" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {([
                ['orders', 'الأوردرات'],
                ['shops', 'المحلات'],
                ['approveShops', 'موافقة المحلات'],
                ['couriers', 'المندوبين'],
                ['money', 'الفلوس'],
              ] as const).map(([key, label]) => (
                <Btn
                  key={key}
                  label={label}
                  small
                  kind={flags[key] ? 'primary' : 'secondary'}
                  onPress={() => setFlags((f) => ({ ...f, [key]: !f[key] }))}
                />
              ))}
            </View>
            <Btn label="ضيفه" small busy={saving} disabled={!assistantPhone.trim()} onPress={addAssistant} />
            {assistantNote ? <Text style={{ fontSize: 12, fontWeight: '700', color: color.muted }}>{assistantNote}</Text> : null}
          </Card>
        </>
      )}
    </Screen>
  );
}
