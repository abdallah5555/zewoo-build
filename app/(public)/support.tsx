import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';

import { Btn, Card, H1, Loading, Note, P, Screen } from '../../src/components/ui';
import { readableDbError } from '../../src/lib/messages';
import { displayAccount } from '../../src/lib/phone';
import { supportWhatsappLink } from '../../src/lib/whatsapp';
import { useAuth } from '../../src/lib/auth';
import { myNameAndRole, supportContact } from '../../src/lib/account';

export default function SupportRedirect() {
  const { session } = useAuth();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let who = displayAccount(session?.user.email) ?? null;
        let roleLabel: string | null = null;
        if (session?.user.id) {
          const me = await myNameAndRole();
          if (me.name) who = me.name;
          const r = me.role;
          roleLabel = r === 'customer' ? 'عميل' : r === 'shop' ? 'محل' : r === 'courier' ? 'مندوب' : r === 'ops' ? 'إدارة' : null;
        }
        const url = (await supportContact(who, roleLabel)) ?? undefined;
        if (!url) throw new Error('NO_LINK');
        // السيرفر لسه بيرجّع رقم خط البيزنس القديم، وده مش بيستقبل رسايل على
        // واتساب. بناخد نص الرسالة بس ونبني اللينك على الرقم اللي شغال.
        let text = '';
        try {
          text = new URL(url).searchParams.get('text') ?? '';
        } catch {
          text = '';
        }
        const linkUrl = supportWhatsappLink(text);
        if (!alive) return;
        setLink(linkUrl);
        Linking.openURL(linkUrl).then(() => setOpened(true)).catch(() => {});
      } catch (caught: any) {
        if (alive) setError(readableDbError(caught?.message ?? 'مش قادر أفتح واتساب'));
      }
    })();
    return () => { alive = false; };
  }, [session?.user.email]);

  async function openLink() {
    if (!link) return;
    setOpenFailed(false);
    try {
      await Linking.openURL(link);
      setOpened(true);
    } catch {
      setOpenFailed(true);
    }
  }

  return (
    <Screen>
      <Btn label="رجوع" kind="ghost" small onPress={() => router.back()} />
      <H1>تواصل مع الإدارة</H1>
      {error ? <Note tone="danger">{error}</Note> : null}
      {!link && !error ? <Loading label="بنجهّز المحادثة" /> : null}
      {link ? (
        <Card>
          <P>بنتقل بيك لمحادثة واتساب مع الإدارة. لو مفتحتش لوحدها، دوس الزرار.</P>
          <Btn label="افتح واتساب" onPress={openLink} />
          {openFailed ? <Note tone="danger">مش قادر أفتح واتساب من هنا. جرّب تفتحه من المتصفح على نفس الجهاز.</Note> : null}
          {opened ? <P muted>لو واتساب مش مفتوح، اتأكد إنه متسطّب على الجهاز.</P> : null}
        </Card>
      ) : null}
    </Screen>
  );
}
