import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { Badge, Btn, Card, Divider, H2, Note, P } from './ui';
import { useI18n } from '../lib/i18n';
import { notificationPermission, requestNotificationPermission } from '../lib/push';
import {
  askBackground,
  autostartSteps,
  backgroundState,
  batterySteps,
  openAppSettings,
  backgroundSteps,
  readConfirmed,
  setConfirmed as saveConfirmed,
  vendor,
  vendorName,
  type BackgroundState,
  type Confirmed,
} from '../lib/keepAlive';

/**
 * الشاشة اللي بتخلي المندوب يفهم ليه التطبيق لازم يفضل شغال، وبتمشيه خطوة خطوة
 * على الإعدادات اللي بتوقف التتبع. كل خطوة ليها زرار بيفتح أقرب صفحة نقدر نفتحها،
 * وحالتها بتتقرا من جديد (إذن الموقع) أو بتتأكد من الشخص (البطارية والتشغيل التلقائي).
 */
export function KeepAliveSteps({ online, role = 'courier' }: { online?: boolean; role?: 'courier' | 'shop' }) {
  const { t, text, ar } = useI18n();
  const shop = role === 'shop';
  const [notify, setNotify] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  const [background, setBackground] = useState<BackgroundState>('undetermined');
  const [confirmed, setConfirmed] = useState<Confirmed>({ battery: false, autostart: false, at: null });
  const [busy, setBusy] = useState<string | null>(null);
  const [justAsked, setJustAsked] = useState(false);

  const refresh = useCallback(async () => {
    setBackground(await backgroundState());
    setConfirmed(await readConfirmed());
    setNotify(await notificationPermission());
  }, []);

  useEffect(() => {
    refresh();
    // رجوع التطبيق من الإعدادات = قراءة جديدة، مش افتراض إن الحاجة اتظبطت.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  async function allowBackground() {
    setBusy('background');
    try {
      setBackground(await askBackground());
      setJustAsked(true);
    } finally {
      setBusy(null);
    }
  }

  async function confirm(kind: 'battery' | 'autostart') {
    setBusy(kind);
    try {
      setConfirmed(await saveConfirmed(kind, true));
    } finally {
      setBusy(null);
    }
  }

  async function allowNotifications() {
    setBusy('notify');
    try {
      await requestNotificationPermission();
      setNotify(await notificationPermission());
    } finally {
      setBusy(null);
    }
  }

  const v = vendor();
  const done = (background === 'granted' ? 1 : 0) + (confirmed.battery ? 1 : 0) + (confirmed.autostart ? 1 : 0) + (notify === 'granted' ? 1 : 0);

  return (
    <Card>
      <H2 style={text}>
        {shop
          ? ar
            ? 'خلي زيو دليفري يوصل الأوردر وانت مش فاتح التطبيق'
            : 'Let Delivery reach you with orders while the app is closed'
          : ar
            ? 'خلي زيو دليفري شغال وانت مش فاتح التطبيق'
            : 'Keep Delivery running in the background'}
      </H2>
      <P muted style={text}>
        {shop
          ? ar
            ? 'لما أوردر جديد ييجي، الإشعار لازم يوصلك في نفس اللحظة. لو الموبايل وقف التطبيق وهو في الخلفية، الإشعار بيتأخر أو ما بيجيش، والأوردر يروح لمحل تاني. محتاج تسمح بأربع حاجات.'
            : 'When a new order comes in the notification has to reach you right then. If the phone stops the app in the background, the notification is late or never arrives and the order goes to another shop. You need to allow four things.'
          : ar
            ? 'وانت مستلم، التطبيق لازم يفضل شغال عشان المحل والعميل يشوفوا مكانك، والطلبات توصلك وانت في الشارع. الموبايل بوقف التطبيقات دي عشان البطارية، فمحتاج تسمح بأربع حاجات.'
            : 'While you are taking orders the app has to keep running so the shop and the customer can see where you are and new orders reach you. Phones stop apps like this to save battery, so you need to allow four things.'}
      </P>
      <P muted style={text}>
        {ar ? `ظبطت ${done} من 4` : `${done} of 4 set`}
        {online === false ? (ar ? ' · خليك مستلم عشان نتابع' : ' · go online so we can watch') : ''}
      </P>

      <Divider />

      {/* ٠. الإشعارات: من غيرها مفيش أوردر بيوصل */}
      <P style={text}>{ar ? '1. الإشعارات مسموحة' : '1. Notifications allowed'}</P>
      <Badge label={notify === 'granted' ? (ar ? 'تمام' : 'done') : ar ? 'ناقص' : 'missing'} tone={notify === 'granted' ? 'ok' : 'warn'} />
      {notify !== 'granted' ? (
        <P muted style={text}>
          {ar
            ? shop
              ? 'من غير إذن الإشعارات مش هتعرف إن فيه أوردر جديد غير لما تفتح التطبيق بنفسك.'
              : 'من غير إذن الإشعارات مش هتعرف إن فيه أوردر جديد غير لما تفتح التطبيق بنفسك.'
            : 'Without notification permission you only learn about a new order by opening the app yourself.'}
        </P>
      ) : null}
      <Btn
        kind={notify === 'granted' ? 'ghost' : 'primary'}
        small
        busy={busy === 'notify'}
        label={notify === 'granted' ? (ar ? 'الإشعارات مظبوطة' : 'Notifications are on') : ar ? 'اسمح بالإشعارات' : 'Allow notifications'}
        onPress={allowNotifications}
      />
      {notify !== 'granted' ? (
        <Btn kind="ghost" small label={ar ? 'افتح إعدادات التطبيق' : 'Open app settings'} onPress={openAppSettings} />
      ) : null}

      <Divider />

      {/* ١. إذن الموقع دايمًا */}
      <P style={text}>{ar ? '2. الموقع «دايمًا»' : '2. Location "all the time"'}</P>
      <Badge label={background === 'granted' ? (ar ? 'تمام' : 'done') : ar ? 'ناقص' : 'missing'} tone={background === 'granted' ? 'ok' : 'warn'} />
      {background !== 'granted'
        ? backgroundSteps(ar).map((line, index) => (
            <P key={line} muted style={text}>
              {index + 1}. {line}
            </P>
          ))
        : null}
      <Btn
        kind={background === 'granted' ? 'ghost' : 'primary'}
        small
        busy={busy === 'background'}
        label={background === 'granted' ? (ar ? 'الإذن مظبوط' : 'Permission is set') : ar ? 'اسمح بالموقع' : 'Allow location'}
        onPress={allowBackground}
      />
      {background !== 'granted' && justAsked ? (
        <Btn kind="ghost" small label={ar ? 'افتح إعدادات التطبيق' : 'Open app settings'} onPress={openAppSettings} />
      ) : null}

      <Divider />

      {/* ٢. البطارية */}
      <P style={text}>{ar ? '3. البطارية: بدون قيود' : '3. Battery: unrestricted'}</P>
      <Badge label={confirmed.battery ? (ar ? 'تمام' : 'done') : ar ? 'ناقص' : 'missing'} tone={confirmed.battery ? 'ok' : 'warn'} />
      {batterySteps(ar).map((line, index) => (
        <P key={line} muted style={text}>
          {index + 1}. {line}
        </P>
      ))}
      <Btn kind="ghost" small label={ar ? 'افتح إعدادات التطبيق' : 'Open app settings'} onPress={openAppSettings} />
      {!confirmed.battery ? (
        <Btn kind="secondary" small busy={busy === 'battery'} label={ar ? 'عملتها' : 'Done it'} onPress={() => confirm('battery')} />
      ) : null}

      <Divider />

      {/* ٣. التشغيل التلقائي */}
      <P style={text}>{ar ? `4. التشغيل التلقائي (${vendorName(v, ar)})` : `4. Autostart (${vendorName(v, ar)})`}</P>
      <Badge label={confirmed.autostart ? (ar ? 'تمام' : 'done') : ar ? 'ناقص' : 'missing'} tone={confirmed.autostart ? 'ok' : 'warn'} />
      {autostartSteps(v, ar).map((line, index) => (
        <P key={line} muted style={text}>
          {index + 1}. {line}
        </P>
      ))}
      <Btn kind="ghost" small label={ar ? 'افتح إعدادات التطبيق' : 'Open app settings'} onPress={openAppSettings} />
      {!confirmed.autostart ? (
        <Btn kind="secondary" small busy={busy === 'autostart'} label={ar ? 'عملتها' : 'Done it'} onPress={() => confirm('autostart')} />
      ) : null}

      <Divider />
      <Note tone={done === 4 ? 'ok' : 'warn'}>
        {done === 4
          ? ar
            ? 'كله مظبوط. لو حسيت إن الطلبات وقفت وهي في الخلفية، ارجع هنا وشوف الحالة.'
            : 'All set. If orders stop arriving while the app is in the background, come back here and check the state.'
          : ar
            ? 'لسه فيه خطوة ناقصة. من غيرها الموبايل ممكن يوقف التطبيق وانت في الشارع.'
            : 'A step is still missing. Without it the phone can stop the app while you are out.'}
      </Note>
      <P muted style={text}>
        {ar
          ? 'بنقرا إذن الموقع من النظام نفسه. البطارية والتشغيل التلقائي مفيش في التطبيق دالة تقراهم، فبنمشي على تأكيدك.'
          : 'We read the location permission from the system. Battery and autostart cannot be read from inside the app yet, so we go by your confirmation.'}
      </P>
      {!t ? null : null}
    </Card>
  );
}
