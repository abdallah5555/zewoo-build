import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Loading, Note, P } from '../../../src/components/ui';
import { readableDbError } from '../../../src/lib/messages';
import { ltrText } from '../../../src/lib/format';
import { opsConfirmNumber, opsUnverifiedNumbers, type UnverifiedNumberRow } from '../../../src/lib/ops';

const ROLE_LABEL: Record<string, string> = {
  courier: 'مندوب',
  shop: 'محل',
  cook: 'مطبخ',
  customer: 'عميل',
};

const STATUS_LABEL: Record<string, string> = {
  approved: 'متوافق عليه',
  pending: 'في المراجعة',
  rejected: 'مرفوض',
};

/**
 * الأرقام اللي لسه ما اتأكدتش — مكان واحد تدوس فيه «أكد الرقم».
 *
 * كان فيه عدّاد على /ops بس، والقايمة اللي وراه كانت بتجيب **العملاء بس**.
 * فالمناديب والمحلات اللي واقفين على «رقمك مش متأكد» مكانش لهم أي مكان هنا،
 * وكارتهم بتختفي من طابور الطلبات بعد الموافقة. النتيجة: مندوب مستنداته كاملة
 * وواخد موافقة يقعد مستني ومحدش يعرف إنه مستني.
 */
export default function AdminNumbers() {
  const [rows, setRows] = useState<UnverifiedNumberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setRows(await opsUnverifiedNumbers());
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل الأرقام'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function confirm(row: UnverifiedNumberRow) {
    setBusy(row.profile_id);
    try {
      await opsConfirmNumber(row.profile_id, true);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش نفع'));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading label="بتحممّل" />;

  // اللي واخد موافقة ومش قادر يشتغل هو أولوية: شغله واقف دلوقتي.
  const blocked = rows.filter((r) => r.review_status === 'approved');
  const rest = rows.filter((r) => r.review_status !== 'approved');

  return (
    <AdminShell
      title="أرقام محتاجة تأكيد"
      subtitle={`${rows.length} رقم`}
      actions={<Btn label="رجوع" kind="secondary" small onPress={() => router.push('/ops' as any)} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}

      <Card>
        <Note tone="warn">
          ما تدوسش «أكد الرقم» غير بعد ما تتكلم مع صاحب الحساب أو تتأكد إن الرقم بتاعه. التأكيد بيفتح الشغل على طول.
        </Note>
      </Card>

      {blocked.length > 0 ? (
        <Card>
          <P muted>دول واخدين موافقة وبرضه مش قادرين يشتغلوا لحد ما الرقم يتأكد:</P>
          {blocked.map((row) => (
            <View key={row.profile_id} style={{ gap: 6, paddingVertical: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Badge label={ROLE_LABEL[row.role] ?? row.role} tone="chip" />
                <Badge label="متوافق عليه" tone="ok" />
                <P>{row.full_name ?? 'بدون اسم'}</P>
              </View>
              <P muted>{ltrText(row.phone ?? '—')}</P>
              <Btn
                label="أكد الرقم"
                small
                busy={busy === row.profile_id}
                onPress={() => void confirm(row)}
              />
            </View>
          ))}
        </Card>
      ) : null}

      {rest.length > 0 ? (
        <Card>
          <P muted>الباقي (لسه في المراجعة أو عملاء):</P>
          {rest.map((row) => (
            <View key={row.profile_id} style={{ gap: 6, paddingVertical: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Badge label={ROLE_LABEL[row.role] ?? row.role} tone="chip" />
                {row.review_status ? <Badge label={STATUS_LABEL[row.review_status] ?? row.review_status} tone="warn" /> : null}
                <P>{row.full_name ?? 'بدون اسم'}</P>
              </View>
              <P muted>{ltrText(row.phone ?? '—')}</P>
              <Btn
                label="أكد الرقم"
                kind="ghost"
                small
                busy={busy === row.profile_id}
                onPress={() => void confirm(row)}
              />
            </View>
          ))}
        </Card>
      ) : null}
    </AdminShell>
  );
}
