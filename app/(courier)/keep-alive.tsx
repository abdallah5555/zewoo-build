import { router } from 'expo-router';

import { Btn, Card, P, Screen } from '../../src/components/ui';
import { KeepAliveSteps } from '../../src/components/KeepAliveSteps';
import { useI18n } from '../../src/lib/i18n';

export default function KeepAliveScreen() {
  const { ar, text } = useI18n();
  return (
    <Screen>
      <Btn kind="ghost" small label={ar ? 'رجوع' : 'Back'} onPress={() => router.back()} />
      <KeepAliveSteps />
      <Card>
        <P muted style={text}>
          {ar
            ? 'لو الموبايل لسه بيوقف التطبيق بعد التلات خطوات: اقفل «توفير البطارية» من شريط الإشعارات، وثبّت التطبيق في قايمة التطبيقات المفتوحة (اقفل قفل صغير جانب كارت التطبيق).'
            : 'If the phone still stops the app after these three steps: turn off Battery saver from the notification shade, and pin the app in the recents list (small lock next to the app card).'}
        </P>
      </Card>
    </Screen>
  );
}
