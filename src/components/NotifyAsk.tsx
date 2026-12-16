import { useEffect, useState } from 'react';
import { Linking } from 'react-native';

import { Btn, Card, P } from './ui';
import { useI18n } from '../lib/i18n';
import { notificationPermission, requestNotificationPermission } from '../lib/push';

/**
 * سؤال الإشعارات في اللحظة اللي بيفرق فيها: أول أوردر للعميل.
 * مش شاشة إعدادات كاملة — سطر وزرار، وبيسكت خالص لو الإذن ممنوح.
 */
export function NotifyAsk() {
  const { ar, text } = useI18n();
  const [state, setState] = useState<'granted' | 'denied' | 'undetermined'>('granted');

  useEffect(() => {
    notificationPermission().then(setState);
  }, []);

  if (state === 'granted') return null;

  return (
    <Card>
      <P style={text}>
        {ar
          ? 'فعّل الإشعارات عشان تعرف أول ما الأوردر يتحرك: المندوب استلم، أو في الطريق، أو وصل.'
          : 'Turn on notifications so you know the moment the order moves: courier accepted, on the way, or arrived.'}
      </P>
      <Btn
        kind="secondary"
        small
        label={ar ? 'فعّل الإشعارات' : 'Turn on notifications'}
        onPress={async () => {
          await requestNotificationPermission();
          setState(await notificationPermission());
        }}
      />
      {state === 'denied' ? (
        <Btn kind="ghost" small label={ar ? 'افتح إعدادات التطبيق' : 'Open app settings'} onPress={() => Linking.openSettings().catch(() => undefined)} />
      ) : null}
    </Card>
  );
}
