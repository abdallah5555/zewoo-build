import { useEffect, useState } from 'react';
import { Image, Modal, Pressable, View } from 'react-native';

import { Text } from './Text';
import { P } from './ui';
import { color, radius, space } from '../design/tokens';
import { documentSignedUrl } from '../lib/documents';

/**
 * صورة مستند قابلة للفتح. المراجع لازم يشوف الرخصة أو صورة المحل بعينه —
 * الصف اللي فيه اسم وحالة بس بيخلي المراجعة ختم مطاطي.
 */
export function DocImage({ path, label, height = 180, missing = false }: { path: string | null | undefined; label: string; height?: number; missing?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    setUrl(null);
    documentSignedUrl(path).then((signed) => {
      if (!alive) return;
      if (!signed) setFailed(true);
      else setUrl(signed);
    });
    return () => {
      alive = false;
    };
  }, [path, reload]);

  if (missing) {
    return <P muted style={{ color: color.danger ?? color.ink }}>الملف مش موجود — الصف مكتوب والملف ما وصلش التخزين. اطلب من المتقدّم يرفعه تاني.</P>;
  }
  if (failed) {
    return <P muted>الملف مش موجود أو مش قادر أفتحه. اطلب من المتقدم يرفعه تاني.</P>;
  }
  if (!url) {
    return (
      <View style={{ height, borderRadius: radius.md, backgroundColor: color.surfaceAlt ?? color.line, alignItems: 'center', justifyContent: 'center' }}>
        <P muted>بتحممّل الصورة…</P>
      </View>
    );
  }
  return (
    <>
      <Pressable onPress={() => { setReload((n) => n + 1); setOpen(true); }}>
        <Image
          source={{ uri: url }}
          style={{ width: '100%', height, borderRadius: radius.md, backgroundColor: color.line }}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', padding: space.md, gap: space.sm }}>
          <Text style={{ color: color.white, fontWeight: '800', textAlign: 'center' }}>{label}</Text>
          <Image source={{ uri: url }} style={{ width: '100%', height: '80%' }} resizeMode="contain" />
          <Pressable onPress={() => setOpen(false)} style={{ alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 22, borderRadius: radius.md, backgroundColor: color.white }}>
            <Text style={{ fontWeight: '800', color: color.ink }}>اقفل</Text>
          </Pressable>
        </View>
      </Modal>
    </>
  );
}
