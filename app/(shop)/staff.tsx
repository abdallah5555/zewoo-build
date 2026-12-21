import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Badge, Btn, Card, Field, H1, H2, Loading, Note, P, Screen, Toggle } from '../../src/components/ui';
import { HelpLink } from '../../src/components/HelpLink';
import { useI18n } from '../../src/lib/i18n';
import { reported } from '../../src/lib/errorReport';
import {
  PRESET_CASHIER,
  PRESET_MANAGER,
  STAFF_NOT_READY,
  inviteShopStaff,
  myShops,
  removeShopStaff,
  shopStaff,
  updateShopStaff,
  type Shop,
  type ShopPermissions,
  type ShopRole,
  type ShopStaff as Staff,
} from '../../src/lib/shops';
import { color, space } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';

type PermissionKey = keyof ShopPermissions;

const PERMISSIONS: { key: PermissionKey; label: string; hint: string; ownerOnly?: boolean }[] = [
  { key: 'orders', label: 'يتعامل مع الطلبات', hint: 'يقبل الأوردر ويعلّمه جاهز' },
  { key: 'counter_sales', label: 'بيع في المحل', hint: 'يسجّل بيعة كاشير وينقص العدد' },
  { key: 'stock_counts', label: 'يشوف عدد المخزن', hint: 'العدد اللي فاضي لكل صنف' },
  { key: 'edit_products', label: 'يعدّل المنتجات والأسعار', hint: 'يضيف صنف أو يغيّر سعره' },
  { key: 'today_money', label: 'يشوف فلوس النهاردة', hint: 'إيراد اليوم وأوردراته' },
  { key: 'cost_profit', label: 'يشوف التكلفة والمكسب', hint: 'مقفول في الأول، وانت اللي تفتحه' },
  { key: 'shop_details', label: 'يعدّل بيانات المحل', hint: 'الاسم والعنوان ووقت التحضير' },
  { key: 'manage_staff', label: 'يدير الموظفين', hint: 'صاحب المحل بس، مفيش حد تاني', ownerOnly: true },
];

const ROLE_LABEL: Record<ShopRole, string> = { owner: 'صاحب المحل', manager: 'مدير', cashier: 'كاشير' };

/** الناس اللي بتشتغل في المحل: صاحب المحل بيدّي كل شخص صلاحياته بنفسه، ويشيله في أي وقت. */
export default function ShopStaff() {
  const { text } = useI18n();
  const router = useRouter();
  const [shop, setShop] = useState<Shop | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<ShopRole>('cashier');
  const [perms, setPerms] = useState<ShopPermissions>(PRESET_CASHIER);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notReady, setNotReady] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (mine: Shop) => {
    try {
      setStaff(await shopStaff(mine.id));
      setNotReady(false);
    } catch (caught) {
      // STAFF_NOT_READY حالة متوقعة (الميزة لسه مقفولة)، مش خطأ يستاهل تنبيه.
      if ((caught as Error).message === STAFF_NOT_READY) setNotReady(true);
      else setError(reported('shop staff load', caught));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        try {
          const shops = await myShops();
          const mine = shops[0] ?? null;
          setShop(mine);
          if (mine) await load(mine);
        } finally {
          setLoading(false);
        }
      })();
    }, [load]),
  );

  function applyPreset(next: ShopRole) {
    setRole(next);
    setPerms(next === 'manager' ? PRESET_MANAGER : PRESET_CASHIER);
  }

  function toggle(key: PermissionKey) {
    if (key === 'manage_staff') return;
    setPerms((current) => ({ ...current, [key]: !current[key] }));
  }

  async function save() {
    if (!shop) return;
    const clean = (editing ? editing.phone ?? '' : phone).replace(/[^\d]/g, '');
    if (!editing && clean.length < 8) {
      setError('اكتب رقم الموبايل كامل الأول.');
      setNote(null);
      return;
    }
    setBusy(editing ? editing.profile_id : 'add');
    setError(null);
    setNote(null);
    const payload: ShopPermissions = { ...perms, manage_staff: false };
    try {
      if (editing) {
        await updateShopStaff(shop.id, editing.profile_id, role, payload);
        setNote(`اتظبطت صلاحيات ${editing.name ?? editing.phone ?? 'العضو'}.`);
        setEditing(null);
      } else {
        await inviteShopStaff(shop.id, clean, role, payload);
        setNote(`اتضاف رقم ${clean} كـ${ROLE_LABEL[role]}، وبيقدر يدخل بحسابه على نفس الرقم.`);
        setPhone('');
      }
      await load(shop);
    } catch (caught) {
      const message = (caught as Error).message;
      if (message === STAFF_NOT_READY) setNotReady(true);
      else setError(reported('shop staff add', caught));
    } finally {
      setBusy(null);
    }
  }

  async function drop(member: Staff) {
    if (!shop) return;
    setBusy(member.profile_id);
    setError(null);
    setNote(null);
    try {
      await removeShopStaff(shop.id, member.profile_id);
      await load(shop);
      setNote(`اتشال ${member.name ?? member.phone ?? 'العضو'} من المحل، ومبقاش له وصول.`);
    } catch (caught) {
      setError(reported('shop staff remove', caught));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading />;

  return (
    <Screen>
      <H1 style={text}>الناس اللي بتشتغل في المحل</H1>
      <HelpLink slug="shop-staff" text="الصلاحيات دي معناها إيه؟" />
      <P muted style={text}>
        {shop ? shop.name : 'المحل'} · إنت اللي بتحدد كل شخص يقدر يعمل إيه. التكلفة والمكسب مقفولين في الأول،
        وتقدر تفتحهم لو إنت عايز.
      </P>

      {note ? <Note tone="ok">{note}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}

      <Card>
        <H2 style={text}>{editing ? `صلاحيات ${editing.name ?? editing.phone ?? ''}` : 'ضيف حد'}</H2>
        {!editing ? (
          <Field
            label="رقم الموبايل"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="01xxxxxxxxx"
            style={text}
          />
        ) : null}

        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
          <Btn label="قالب كاشير" small kind={role === 'cashier' ? 'primary' : 'ghost'} onPress={() => applyPreset('cashier')} />
          <Btn label="قالب مدير" small kind={role === 'manager' ? 'primary' : 'ghost'} onPress={() => applyPreset('manager')} />
        </View>
        <P muted style={[text, { fontSize: 12 }]}>القوالب نقطة بداية بس، عدّل أي سويتش تحت قبل ما تحفظ.</P>

        <View style={{ marginTop: space.sm }}>
          {PERMISSIONS.map((item) => (
            <View
              key={item.key}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.sm,
                paddingVertical: 10,
                borderBottomWidth: 1,
                borderBottomColor: color.line,
              }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[text, { fontWeight: '700' }]}>{item.label}</Text>
                <Text style={[text, { color: color.muted, fontSize: 12 }]}>{item.hint}</Text>
              </View>
              <Toggle
                value={item.ownerOnly ? false : Boolean(perms[item.key])}
                onChange={() => toggle(item.key)}
                disabled={item.ownerOnly}
              />
            </View>
          ))}
        </View>

        <Btn
          label={editing ? 'احفظ الصلاحيات' : 'ضيف للمحل'}
          busy={busy === (editing ? editing.profile_id : 'add')}
          onPress={save}
          style={{ marginTop: space.md }}
        />
        {editing ? <Btn label="إلغاء التعديل" kind="ghost" onPress={() => setEditing(null)} /> : null}
      </Card>

      <Card>
        <H2 style={text}>الشغالين دلوقتي</H2>
        {staff.length === 0 ? (
          <P muted style={text}>مفيش حد غيرك لسه.</P>
        ) : (
          staff.map((member) => (
            <View
              key={member.profile_id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.sm,
                paddingVertical: space.sm,
                borderBottomWidth: 1,
                borderBottomColor: color.line,
              }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[text, { fontWeight: '700' }]} numberOfLines={1}>
                  {member.name ?? member.phone ?? '—'}
                </Text>
                <Text style={[text, { color: color.muted, fontSize: 12 }]}>{member.phone ?? '—'}</Text>
              </View>
              <Badge label={ROLE_LABEL[member.role] ?? member.role} tone={member.role === 'owner' ? 'ok' : 'chip'} />
              {member.role !== 'owner' ? (
                <>
                  <Btn
                    label="صلاحيات"
                    small
                    kind="ghost"
                    onPress={() => {
                      setEditing(member);
                      setRole(member.role);
                      setPerms(member.permissions ?? PRESET_CASHIER);
                    }}
                  />
                  <Btn label="شيل" small kind="ghost" busy={busy === member.profile_id} onPress={() => drop(member)} />
                </>
              ) : null}
            </View>
          ))
        )}
      </Card>

      <P muted style={[text, { fontSize: 12 }]}>
        عميل مسجّل عندنا ينفع يتضاف ويشتغل في المحل ويفضل حسابه العميل زي ما هو، وبيقدر يدخل جانب المحل من سويتش
        «محلي». المندوب مينفعش، لأن كاش المحل وكاش التوصيل ما يبقوش في إيد واحدة.
      </P>
      <Btn label="رجوع" kind="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
