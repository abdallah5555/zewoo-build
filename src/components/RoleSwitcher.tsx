import { useEffect, useState } from 'react';
import { router } from 'expo-router';

import { Btn, Card, Divider, H2, Note, P } from './ui';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { readableDbError } from '../lib/messages';
import {
  ROLE_LABELS,
  canSwitchRoles,
  readTestMode,
  roleHomePath,
  setTestMode,
  switchMyRole,
  type SwitchableRole,
} from '../lib/roleSwitch';

const ORDER: SwitchableRole[] = ['customer', 'shop', 'courier', 'ops'];

/**
 * سويتش الفئات لحساب عبدالله بس. البوابة الحقيقية في الداتابيز
 * (switch_my_role بترفض أي حساب تاني)، وده مجرد إننا نخفي الكارت عن الناس.
 */
export function RoleSwitcher() {
  const { profile, refreshProfile } = useAuth();
  const { ar, text } = useI18n();
  const [busy, setBusy] = useState<SwitchableRole | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [testRole, setTestRole] = useState<SwitchableRole | null>(null);

  useEffect(() => {
    readTestMode().then(setTestRole);
  }, []);

  if (!canSwitchRoles(profile?.id)) return null;

  async function go(role: SwitchableRole) {
    setBusy(role);
    setError(null);
    setDone(null);
    try {
      const result = await switchMyRole(role);
      await setTestMode(result.role === 'ops' ? null : result.role);
      setTestRole(result.role === 'ops' ? null : result.role);
      await refreshProfile();
      setDone(
        ar
          ? `بقيت ${ROLE_LABELS[result.role].ar}${result.made ? ` · اتجهز ${result.made} صف` : ''}${result.dropped ? ` · اتشال ${result.dropped} صف` : ''}`
          : `Now ${ROLE_LABELS[result.role].en}${result.made ? ` · ${result.made} rows added` : ''}${result.dropped ? ` · ${result.dropped} rows removed` : ''}`,
      );
      router.replace(roleHomePath(result.role) as never);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <H2 style={text}>{ar ? 'تبديل الفئة' : 'Switch category'}</H2>
      <P muted style={text}>
        {ar
          ? 'بيديك الفئة الحقيقية مش شكلها: صف المندوب، وعضوية المحل، والرجوع للإدارة. مفيش خروج ودخول.'
          : 'Gives you the real category, not a lookalike: the courier row, the shop membership, and back to ops. No sign out.'}
      </P>
      <P muted style={text}>
        {ar ? `انت دلوقتي: ${ROLE_LABELS[(profile?.role as SwitchableRole) ?? 'customer'].ar}` : `You are: ${ROLE_LABELS[(profile?.role as SwitchableRole) ?? 'customer'].en}`}
        {testRole ? (ar ? ` · وضع التجربة شغال (${ROLE_LABELS[testRole].ar})` : ` · test mode (${ROLE_LABELS[testRole].en})`) : ''}
      </P>
      <Divider />
      {ORDER.map((role) => (
        <Btn
          key={role}
          small
          kind={profile?.role === role ? 'ghost' : 'secondary'}
          busy={busy === role}
          label={ar ? ROLE_LABELS[role].ar : ROLE_LABELS[role].en}
          onPress={() => go(role)}
        />
      ))}
      {done ? <Note tone="ok">{done}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
      <P muted style={text}>
        {ar
          ? 'محل التجربة اسمه «محل تجربة — عبدالله» فأوردراته وفلوسه تبان على طول. لو خرجت من المحل وهو فيه أوردرات، المحل بيفضل.'
          : 'The test shop is named «محل تجربة — عبدالله» so its orders and money stand out. If you leave the shop role while it has orders, the shop stays.'}
      </P>
    </Card>
  );
}
