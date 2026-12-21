import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { Btn, Card, Divider, Field, H2, Note, P, Row } from './ui';
import { Text } from './Text';
import { useI18n } from '../lib/i18n';
import { readableDbError } from '../lib/messages';
import {
  addSlot,
  confirmTransfer,
  markTransferNotReceived,
  myShopSlots,
  removeSlot,
  shopPendingTransfers,
  slotClock,
  slotDay,
  type PendingTransfer,
  type ShopSlot,
} from '../lib/booking';
import { myShopPrivate, updateShop } from '../lib/shops';

/**
 * الحجز المسبق للمطبخ البيتي: أوقات بتحددها هي بسقف، وتحويلات مستنية تأكيد.
 *
 * القاعدة: المطبخ مالوش زرار «رفض». عنده «أكدت الاستلام» أو «لسه ما وصلنيش»؛
 * والتاني معناه إن الساعة بتكمل، ولو خلصت الأوردر بيتلغي والفلوس بتبقى مسألة
 * بينه وبين العميل — المنصة مش وسيط.
 */
export function BookingManager({ shopId }: { shopId: string }) {
  const { text } = useI18n();
  const [slots, setSlots] = useState<ShopSlot[]>([]);
  const [transfers, setTransfers] = useState<PendingTransfer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(() => new Date().toISOString().slice(0, 10));
  const [from, setFrom] = useState('14:00');
  const [to, setTo] = useState('15:00');
  const [capacity, setCapacity] = useState('5');
  const [wallet, setWallet] = useState('');
  const walletLoadedRef = useRef(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [slotRows, transferRows] = await Promise.all([
        myShopSlots(shopId).catch(() => []),
        shopPendingTransfers(shopId).catch(() => []),
      ]);
      setSlots(slotRows);
      setTransfers(transferRows);
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحمّل الأوقات'));
    }
  }, [shopId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // رقم المحفظة/إنستاباي: من غير الرقم ده العميل ما يعرفش يحوّل، والحجز بيقف.
  // بنقراه مرة واحدة عند الفتح، وبنقف عن القراية بعدها عشان ما نمسحش اللي
  // بتكتبه وهي بتحفظ.
  useFocusEffect(
    useCallback(() => {
      if (walletLoadedRef.current) return;
      myShopPrivate()
        .then((priv) => {
          const mine = priv.find((row) => row.shop_id === shopId);
          setWallet(mine?.wallet_number ?? '');
          walletLoadedRef.current = true;
        })
        .catch(() => undefined);
    }, [shopId]),
  );

  async function run(fn: () => Promise<void>, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(done);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش نفع'));
    } finally {
      setBusy(false);
    }
  }

  const cap = Math.min(50, Math.max(1, Number(capacity.replace(/[^0-9]/g, '')) || 5));

  const days = [0, 1, 2, 3].map((offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  });

  return (
    <>
      <Card>
        <H2 style={text}>فلوس الأكل</H2>
        <P muted style={text}>
          العميل بيحوّل لك على الرقم ده قبل ما تطبخي. اكتبيه مرة واحدة هنا، وهو اللي بيظهر له في الأوردر.
        </P>
        <Field
          label="رقم المحفظة أو إنستاباي"
          value={wallet}
          onChangeText={setWallet}
          placeholder="01000000000"
        />
        <Btn
          label={wallet.trim() ? 'احفظي الرقم' : 'امسحي الرقم'}
          kind={wallet.trim() ? 'primary' : 'secondary'}
          busy={busy}
          onPress={() =>
            run(
              () => updateShop(shopId, { wallet_number: wallet.trim() || null }),
              wallet.trim() ? 'الرقم اتحفظ — ده اللي العميل هيحوّل عليه' : 'الرقم اتشال',
            )
          }
        />
        {!wallet.trim() ? (
          <Note tone="warn">من غير الرقم ده العميل مش هيعرف يحوّل، والحجز بيفضل واقف.</Note>
        ) : null}
      </Card>

      <Card>
        <H2 style={text}>أوقات الحجز المسبق</H2>
        <P muted style={text}>
          العميل بيحجز من الأوقات دي وبيحوّل لك مباشرة. السقف الافتراضي ٥ في الوقت — تقدر ترفعه، ومتقللوش عن ١.
        </P>
        {error ? <Note tone="danger">{error}</Note> : null}
        {notice ? <Note tone="ok">{notice}</Note> : null}
        {slots.length === 0 ? (
          <P muted style={text}>مفيش أوقات مفتوحة. ضيف وقت تحت وابدأ.</P>
        ) : (
          slots.map((slot) => (
            <View key={slot.id} style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }}>
              <Row label={`${slotDay(slot.day)} · ${slotClock(slot.from_time)} — ${slotClock(slot.to_time)}`} value={`سقف ${slot.capacity}`} />
              <Btn label="امسح" kind="ghost" small busy={busy} onPress={() => run(() => removeSlot(slot.id), 'الوقت اتشال')} />
            </View>
          ))
        )}
        <Divider />
        <P muted style={text}>ضيف وقت</P>
        <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
          {days.map((d) => (
            <Btn
              key={d}
              small
              kind={d === day ? 'primary' : 'secondary'}
              label={slotDay(d)}
              onPress={() => setDay(d)}
            />
          ))}
        </View>
        <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
          {['12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'].map((h) => (
            <Btn key={h} small kind={h === from ? 'primary' : 'secondary'} label={slotClock(h)} onPress={() => {
              setFrom(h);
              setTo(`${String(Number(h.slice(0, 2)) + 1).padStart(2, '0')}:00`);
            }} />
          ))}
        </View>
        <Row label="الوقت" value={`من ${slotClock(from)} لـ ${slotClock(to)}`} />
        <P muted style={text}>السقف (عدد الأوردرات في الوقت)</P>
        <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 10 }}>
          <Btn label="−" kind="secondary" small onPress={() => setCapacity(String(Math.max(1, cap - 1)))} />
          <Text style={[text, { fontSize: 22, minWidth: 40, textAlign: 'center' }]}>{String(cap)}</Text>
          <Btn label="+" kind="secondary" small onPress={() => setCapacity(String(Math.min(50, cap + 1)))} />
        </View>
        <Btn
          label="ضيف الوقت"
          busy={busy}
          onPress={() =>
            run(
              () =>
                addSlot({
                  shopId,
                  day,
                  fromTime: from,
                  toTime: to,
                  capacity: cap,
                }),
              'الوقت اتضاف',
            )
          }
        />
      </Card>

      <Card>
        <H2 style={text}>تحويلات مستنية تأكيد</H2>
        {transfers.length === 0 ? (
          <P muted style={text}>مفيش تحويل مستني. لما عميل يحجز ويقول إنه حوّل، هيظهر هنا.</P>
        ) : (
          transfers.map((row) => (
            <View key={row.order_id} style={{ gap: 6 }}>
              <Row
                label={row.code ? `#${row.code}` : 'أوردر رقم مش معروف دلوقتي'}
                value={row.reference ? `رقم العملية: ${row.reference}` : 'من غير رقم عملية'}
              />
              <P muted style={text}>
                {`لحد ${slotClock(new Date(row.expires_at).toTimeString().slice(0, 5))} — لو ما أكدتش، الأوردر بيتلغي لوحده والفلوس بتبقى بينك وبين العميل.`}
              </P>
              <View style={{ flexDirection: 'row-reverse', gap: 8 }}>
                <Btn
                  label="أكدت الاستلام"
                  kind="primary"
                  small
                  busy={busy}
                  onPress={() => run(() => confirmTransfer(row.order_id), 'اتأكد ✓')}
                />
                <Btn
                  label="لسه ما وصلنيش"
                  kind="secondary"
                  small
                  busy={busy}
                  onPress={() => run(() => markTransferNotReceived(row.order_id), 'اتسجل — الساعة بتكمل')}
                />
              </View>
              <Divider />
            </View>
          ))
        )}
        <Text style={[text, { fontSize: 11, opacity: 0.7 }]}>
          المنصة مش وسيط في التحويل ومش ضامنة. اللي بيوصلك من العميل بيفضل بينك وبينه.
        </Text>
      </Card>
    </>
  );
}
