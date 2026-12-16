import { useCallback, useEffect, useState } from 'react';
import { AppState, ScrollView, StyleSheet, View } from 'react-native';
import * as Location from 'expo-location';

import { Badge, Btn, Card, Divider, H1, Note, P } from './ui';
import { Text } from './Text';
import { color, space, type as T } from '../design/tokens';
import { useI18n } from '../lib/i18n';
import { markFirstRunSeen } from '../lib/firstRun';
import { notificationPermission, requestNotificationPermission } from '../lib/push';
import {
  askBackground,
  autostartSteps,
  backgroundState,
  openAppSettings,
  readConfirmed,
  setConfirmed as saveConfirmed,
  vendor,
  vendorName,
  type BackgroundState,
  type Confirmed,
} from '../lib/keepAlive';

type Tone = 'ok' | 'warn' | 'chip';

/**
 * أول مرة التطبيق يتفتح بعد التنزيل: كل إذن التطبيق ممكن يحتاجه، وليه،
 * وحالته من النظام نفسه. الترتيب مقصود لأن أندرويد بيرفض يطلب اللي بعده
 * قبل اللي قبله (الموقع الدايم بعد الموقع العادي).
 */
export function FirstRunPermissions({ onDone }: { onDone: () => void }) {
  const { ar, text } = useI18n();
  const [notify, setNotify] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  const [foreground, setForeground] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  const [background, setBackground] = useState<BackgroundState>('undetermined');
  const [confirmed, setConfirmed] = useState<Confirmed>({ battery: false, autostart: false, at: null });
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setNotify(await notificationPermission());
    try {
      const fg = await Location.getForegroundPermissionsAsync();
      setForeground(fg.granted ? 'granted' : fg.canAskAgain ? 'undetermined' : 'denied');
    } catch {
      setForeground('undetermined');
    }
    setBackground(await backgroundState());
    setConfirmed(await readConfirmed());
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  async function run(key: string, work: () => Promise<unknown>) {
    setBusy(key);
    try {
      await work();
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  const v = vendor();
  const missing: string[] = [];
  if (notify !== 'granted') missing.push(ar ? 'الإشعارات' : 'notifications');
  if (foreground !== 'granted') missing.push(ar ? 'الموقع' : 'location');

  const badge = (on: boolean) => (
    <Badge label={on ? (ar ? 'تمام' : 'done') : ar ? 'مش مسموح' : 'not allowed'} tone={(on ? 'ok' : 'warn') as Tone} />
  );

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <H1 style={text}>{ar ? 'أذونات زيو دليفري' : 'Delivery permissions'}</H1>
        <P muted style={text}>
          {ar
            ? 'زيو دليفري محتاج حاجات قليلة من موبايلك، وكل واحدة ليها سبب. بنطلب هنا اللي محتاجينه عشان تتصفح وتطلب، والباقي بنطلبه في وقته.'
            : 'Delivery needs a few things from your phone, each for a reason. Here we ask only what browsing and ordering need; the rest is asked when it is needed.'}
        </P>

        <Card>
          <View style={styles.row}>
            <Text style={[T.h2, text]}>{ar ? '1. الإشعارات' : '1. Notifications'}</Text>
            {badge(notify === 'granted')}
          </View>
          <P muted style={text}>
            {ar
              ? 'عشان تعرف إن الأوردر اتحرك، والمحل يعرف إن فيه أوردر جديد، والمندوب توصله الطلبات. من غيرها مش هيوصلك غير لما تفتح التطبيق بنفسك.'
              : 'So you know the order moved, the shop knows a new order arrived, and the courier gets requests. Without it nothing reaches you until you open the app yourself.'}
          </P>
          <Btn
            small
            kind={notify === 'granted' ? 'ghost' : 'primary'}
            busy={busy === 'notify'}
            label={notify === 'granted' ? (ar ? 'مسموح' : 'allowed') : ar ? 'اسمح بالإشعارات' : 'Allow notifications'}
            onPress={() => run('notify', async () => { await requestNotificationPermission(); })}
          />
        </Card>

        <Card>
          <View style={styles.row}>
            <Text style={[T.h2, text]}>{ar ? '2. الموقع وانت بتستخدم التطبيق' : '2. Location while using the app'}</Text>
            {badge(foreground === 'granted')}
          </View>
          <P muted style={text}>
            {ar
              ? 'عشان نلاقي المحلات القريبة منك، ونحدد عنوانك على الخريطة بدل ما تكتبه، ونحسب التوصيل.'
              : 'So we find shops near you, put your address on the map instead of typing it, and price the delivery.'}
          </P>
          <Btn
            small
            kind={foreground === 'granted' ? 'ghost' : 'primary'}
            busy={busy === 'location'}
            label={foreground === 'granted' ? (ar ? 'مسموح' : 'allowed') : ar ? 'اسمح بالموقع' : 'Allow location'}
            onPress={() => run('location', async () => { await Location.requestForegroundPermissionsAsync(); })}
          />
        </Card>

        <Note tone="warn">
          {ar
            ? 'لو انت مندوب أو صاحب محل: خطوة «الموقع دايمًا» واستثناء البطارية والتشغيل التلقائي مش هنا. بنطلبها في وقتها — أول ما تشغّل الاستلام كمندوب، أو أول ما تفتح لوحة طلبات المحل — لأن أندرويد بيرفض يطلبها قبل كده، ولأنها مالهاش معنى قبل ما تشوف الشغل نفسه. الشاشة اللي بتطلبها فيها شرحها وزرار لكل واحدة.'
            : 'If you are a courier or a shop: the "all the time" location step, the battery exemption and autostart are not here. We ask for them in context — the moment you turn availability on as a courier, or open a shop orders board — because Android refuses them earlier and they mean nothing before you have seen the work. That screen explains each one and has a button for each.'}
        </Note>
        <Divider />
        <Note tone={missing.length === 0 ? 'ok' : 'warn'}>
          {missing.length === 0
            ? ar
              ? 'كل حاجة مسموحة. تمام.'
              : 'Everything is allowed. Good.'
            : ar
              ? `لسه مش مسموح: ${missing.join(' · ')}. التطبيق شغال، بس الأوردرات والمتابعة هيبقوا أنقص.`
              : `Still not allowed: ${missing.join(' · ')}. The app works, but orders and tracking will be limited.`}
        </Note>
        <Btn
          label={
            missing.length === 0
              ? ar
                ? 'يلا بينا'
                : "Let's go"
              : ar
                ? 'كممّل من غير الأذونات'
                : 'Continue without them'
          }
          kind={missing.length === 0 ? 'primary' : 'ghost'}
          onPress={async () => {
            await markFirstRunSeen();
            onDone();
          }}
        />
        <P muted style={text}>
          {ar
            ? 'تقدر تظبط أي إذن بعدين من «حسابي» أو من شاشة «خلي زيو دليفري شغال في الخلفية».'
            : 'You can change any permission later from your account or from the "keep Delivery running" screen.'}
        </P>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  scroll: { padding: space.lg, gap: space.md, paddingBottom: space.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'space-between' },
});
