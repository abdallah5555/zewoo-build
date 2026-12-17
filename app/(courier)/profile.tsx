import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Btn, Card, H1, H2, ListRow, Note, P, Row, Screen } from '../../src/components/ui';
import { VersionFoot } from '../../src/components/VersionFoot';
import { LegalLinks } from '../../src/components/LegalLinks';
import { BiometricSetting } from '../../src/components/BiometricSetting';
import { DeleteAccount } from '../../src/components/DeleteAccount';
import { RoleTabs } from '../../src/components/RoleTabs';
import { useAuth } from '../../src/lib/auth';
import { useI18n } from '../../src/lib/i18n';
import { displayAccount } from '../../src/lib/phone';
import { appRuntimeLabel, appVersionLabel } from '../../src/lib/appVersion';
import { color, space, type as T } from '../../src/design/tokens';
import { Text } from '../../src/components/Text';
import { RoleSwitcher } from '../../src/components/RoleSwitcher';
import { NumberConfirm } from '../../src/components/NumberConfirm';

/** بروفايل المندوب: بياناته ومستنداته وتقييمه، بعيد عن شاشة الشغل. */
export default function CourierProfile() {
  const { session, profile, signOut, refreshProfile } = useAuth();
  const { t, text, ltr } = useI18n();
  const router = useRouter();
  const account = profile?.full_name?.trim() || displayAccount(session?.user.email) || '';
  const initial = account.trim().charAt(0) || 'م';

  return (
    <Screen footer={<RoleTabs role="courier" active="profile" />}>
      <H1 style={text}>حسابي</H1>
      <RoleSwitcher />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...T.h2, color: color.primaryDark }}>{initial}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[T.h2, text]} numberOfLines={1}>{account}</Text>
            <Text style={[T.small, ltr, { color: color.muted }]}>{displayAccount(session?.user.email)}</Text>
          </View>
        </View>
        {/* الرقم مش متأكد = المندوب مش هيعرف يفتح سلة ولا يشتغل، ولازم الشاشة
            تقوله كده وتوريه الطريق. السكوت هنا بيقرا كإن التطبيق باظ. */}
        {profile?.number_confirmed ? (
          <Note tone="ok">رقمك متأكد ✓</Note>
        ) : (
          <>
            <Note tone="warn">رقمك لسه مش متأكد. ده مش بيمنعك من الشغل — بس علامة «موثّق» بتظهر لما الإدارة تأكده.</Note>
            <NumberConfirm
              phone={profile?.phone ?? null}
              confirmed={false}
              onChanged={() => { void refreshProfile(); }}
              body="رقمك بيتأكد من فريقنا. أول ما يتأكد، تاب «الطلبات» هيفتح لك الباسكتس وتقدر تشتغل — ومش محتاج تعمل حاجة تانية من عندك."
            />
          </>
        )}
        {/* النسخة والـruntime: من غيرهم المندوب ما يعرفش إذا كان شغّال على
            باندل قديم، وده ضيّع نص ساعة على تاب مفتوح قبل النشر. */}
        <Row label="النسخة" value={appVersionLabel()} />
        <Row label="التشغيل" value={appRuntimeLabel()} />
      </Card>

      <Card>
        <H2 style={text}>الشغل والمركبة</H2>
        <Btn label="بيانات المركبة والمستندات" kind="ghost" onPress={() => router.push('/courier' as never)} />
      </Card>

      <Card>
        <ListRow icon="info" title={t('helpCenter')} onPress={() => router.push('/help' as never)} />
      </Card>

      <Card>
        <BiometricSetting />
        <DeleteAccount />
        <LegalLinks />
      </Card>

      <Btn label={t('signOut')} kind="secondary" onPress={() => signOut()} />
          <VersionFoot />
    </Screen>
  );
}
