import * as ImagePicker from 'expo-image-picker';
import { color } from '../../../src/design/tokens';
import { readableDbError } from '../../../src/lib/messages';
import { useCallback, useState } from 'react';
import { Image, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Field, Note, Row, Toggle } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import {
  adMediaUrl,
  AD_MEDIA_MAX_BYTES,
  AD_VIDEO_MAX_SECONDS,
  opsAdSlots,
  opsDeleteAd,
  opsMoveAd,
  opsSaveAd,
  opsSetAdSlot,
  uploadAdMedia,
  type OpsAd,
  type OpsAdSlot,
} from '../../../src/lib/ads';

type Draft = {
  slot_key: OpsAdSlot['key'];
  id: string | null;
  media_type: 'image' | 'video';
  media_path: string;
  local_uri: string | null;
  title: string;
  body: string;
  link_url: string;
  advertiser: string;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
};

function when(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('ar-EG', { dateStyle: 'short' });
}

export default function AdminAds() {
  const [slots, setSlots] = useState<OpsAdSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setSlots(await opsAdSlots());
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل الإعلانات'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  function startNew(slotKey: OpsAdSlot['key']) {
    setDraft({
      slot_key: slotKey,
      id: null,
      media_type: 'image',
      media_path: '',
      local_uri: null,
      title: '',
      body: '',
      link_url: '',
      advertiser: '',
      starts_at: '',
      ends_at: '',
      is_active: true,
    });
  }

  function startEdit(slotKey: OpsAdSlot['key'], ad: OpsAd) {
    setDraft({
      slot_key: slotKey,
      id: ad.id,
      media_type: ad.media_type,
      media_path: ad.media_path,
      local_uri: null,
      title: ad.title ?? '',
      body: ad.body ?? '',
      link_url: ad.link_url ?? '',
      advertiser: ad.advertiser ?? '',
      starts_at: ad.starts_at ? ad.starts_at.slice(0, 10) : '',
      ends_at: ad.ends_at ? ad.ends_at.slice(0, 10) : '',
      is_active: ad.is_active,
    });
  }

  async function pick(draftNow: Draft) {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError('محتاج إذن الصور عشان ترفع الوسيط.');
      return;
    }
    const isVideo = draftNow.media_type === 'video';
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: isVideo ? ImagePicker.MediaTypeOptions.Videos : ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      videoMaxDuration: AD_VIDEO_MAX_SECONDS,
    });
    if (picked.canceled || !picked.assets?.length) return;
    const asset = picked.assets[0];
    if (isVideo && asset.duration && asset.duration > AD_VIDEO_MAX_SECONDS * 1000) {
      setError(`الفيديو لازم يكون ${AD_VIDEO_MAX_SECONDS} ثانية أو أقل.`);
      return;
    }
    if (asset.fileSize && asset.fileSize > AD_MEDIA_MAX_BYTES) {
      setError('الملف أكبر من ٨ ميجا. صغّره وجرب تاني.');
      return;
    }
    setBusy('upload');
    setError(null);
    try {
      const path = await uploadAdMedia(asset.uri, draftNow.media_type);
      setDraft({ ...draftNow, media_path: path, local_uri: asset.uri });
    } catch (e: any) {
      setError(e?.message === 'FILE_TOO_BIG' ? 'الملف أكبر من ٨ ميجا.' : (readableDbError(e?.message ?? 'الرفع ماحصلش')));
    } finally {
      setBusy(null);
    }
  }

  async function save(draftNow: Draft) {
    if (!draftNow.media_path) {
      setError('ارفع صورة أو فيديو الأول.');
      return;
    }
    setBusy('save');
    setError(null);
    try {
      await opsSaveAd({
        id: draftNow.id,
        slot_key: draftNow.slot_key,
        media_type: draftNow.media_type,
        media_path: draftNow.media_path,
        title: draftNow.title,
        body: draftNow.body,
        link_url: draftNow.link_url,
        advertiser: draftNow.advertiser,
        starts_at: draftNow.starts_at ? `${draftNow.starts_at}T00:00:00` : null,
        ends_at: draftNow.ends_at ? `${draftNow.ends_at}T23:59:59` : null,
        is_active: draftNow.is_active,
      });
      setDraft(null);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'الحفظ ماحصلش'));
    } finally {
      setBusy(null);
    }
  }

  async function toggleSlot(slot: OpsAdSlot, on: boolean) {
    setBusy(slot.key);
    setError(null);
    try {
      await opsSetAdSlot(slot.key, on);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'السويتش ماتغيرش'));
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    setBusy(id);
    setError(null);
    try {
      await opsDeleteAd(id);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'الحذف ماحصلش'));
    } finally {
      setBusy(null);
    }
  }

  async function move(id: string, direction: -1 | 1) {
    setBusy(id);
    setError(null);
    try {
      await opsMoveAd(id, direction);
      await load();
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'الترتيب ماتغيرش'));
    } finally {
      setBusy(null);
    }
  }

  const totalAds = slots.reduce((n, slot) => n + slot.ads_count, 0);
  const liveSlots = slots.filter((slot) => slot.is_on).length;

  return (
    <AdminShell
      title="الإعلانات"
      subtitle={`${slots.length} مساحة · ${totalAds} إعلان`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={() => load()} />}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="مساحات" value={String(slots.length)} hint="أماكن الإعلانات في التطبيق" />
        <Kpi label="شغالة" value={String(liveSlots)} tone={liveSlots ? 'earned' : 'neutral'} hint="ظاهرة للناس" />
        <Kpi label="إعلانات" value={String(totalAds)} hint="محفوظة في المساحات" />
      </View>

      <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
        كل مساحة ليها سويتش لوحدها. مساحة مقفولة أو فاضية مش بتظهر في التطبيق خالص.
      </Text>
      {error ? <Note tone="danger">{error}</Note> : null}
      {loading ? <Card><Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>بتحممّل الإعلانات…</Text></Card> : null}

      {slots.map((slot) => (
        <Card key={slot.key}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>{slot.title_ar}</Text>
              {slot.note_ar ? <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted, lineHeight: 19 }}>{slot.note_ar}</Text> : null}
            </View>
            <Toggle value={slot.is_on} onChange={(on) => toggleSlot(slot, on)} disabled={busy === slot.key} />
          </View>
          <Row label="الحالة" value={slot.is_on ? 'شغالة' : 'مقفولة'} />
          <Row label="عدد الإعلانات" value={String(slot.ads_count)} />

          {slot.ads.map((ad) => (
            <View
              key={ad.id}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
              {ad.media_type === 'image' ? (
                <Image source={{ uri: adMediaUrl(ad.media_path) }} style={{ width: 48, height: 48, borderRadius: 10 }} />
              ) : (
                <View
                  style={{
                    width: 48, height: 48, borderRadius: 10, backgroundColor: color.ink,
                    alignItems: 'center', justifyContent: 'center',
                  }}>
                  <Text style={{ color: color.surface, fontSize: 11 }}>فيديو</Text>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13.5, fontWeight: '700', color: color.ink }}>{ad.title ?? 'بدون عنوان'}</Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }}>
                  {ad.advertiser ?? 'بدون معلن'} · {ad.is_active ? 'شغال' : 'موقوف'} ·{' '}
                  {when(ad.starts_at)} → {when(ad.ends_at)}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }}>
                  مشاهدة {ad.views} · دوس {ad.clicks}
                </Text>
              </View>
            </View>
          ))}

          {slot.ads.map((ad) => (
            <View key={`${ad.id}-actions`} style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <Btn label="↑" kind="secondary" small onPress={() => move(ad.id, -1)} />
              <Btn label="↓" kind="secondary" small onPress={() => move(ad.id, 1)} />
              <Btn label="تعديل" kind="secondary" small onPress={() => startEdit(slot.key, ad)} />
              <Btn label="حذف" kind="secondary" small onPress={() => remove(ad.id)} />
            </View>
          ))}

          <Btn label="أضف إعلان" kind="secondary" small onPress={() => startNew(slot.key)} />
        </Card>
      ))}

      {draft ? (
        <Card>
          <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>{draft.id ? 'تعديل إعلان' : 'إعلان جديد'}</Text>
          <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }}>المساحة: {slots.find((slot) => slot.key === draft.slot_key)?.title_ar}</Text>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn
              label="صورة"
              kind={draft.media_type === 'image' ? 'primary' : 'ghost'}
              small
              onPress={() => setDraft({ ...draft, media_type: 'image', media_path: '', local_uri: null })}
            />
            <Btn
              label={`فيديو (${AD_VIDEO_MAX_SECONDS} ثانية)`}
              kind={draft.media_type === 'video' ? 'primary' : 'ghost'}
              small
              onPress={() => setDraft({ ...draft, media_type: 'video', media_path: '', local_uri: null })}
            />
          </View>

          {draft.local_uri && draft.media_type === 'image' ? (
            <Image source={{ uri: draft.local_uri }} style={{ width: '100%', height: 140, borderRadius: 12 }} />
          ) : null}
          {draft.media_path && !draft.local_uri ? (
            <Text style={{ fontSize: 12, fontWeight: '600', color: color.muted }}>الوسيط مرفوع وجاهز.</Text>
          ) : null}
          <Btn
            label={draft.media_path ? 'غيّر الوسيط' : 'ارفع الوسيط'}
            kind="ghost"
            small
            busy={busy === 'upload'}
            onPress={() => pick(draft)}
          />

          <Field label="العنوان" value={draft.title} onChangeText={(title) => setDraft({ ...draft, title })} placeholder="عرض على الحلويات" />
          <Field label="سطر قصير" value={draft.body} onChangeText={(body) => setDraft({ ...draft, body })} placeholder="خصم ٢٠٪ لحد آخر الشهر" />
          <Field label="المعلن" value={draft.advertiser} onChangeText={(advertiser) => setDraft({ ...draft, advertiser })} placeholder="اسم المحل أو الشركة" />
          <Field label="لينك (اختياري)" value={draft.link_url} onChangeText={(link_url) => setDraft({ ...draft, link_url })} placeholder="https://..." />
          <Field label="يبدأ (اختياري)" value={draft.starts_at} onChangeText={(starts_at) => setDraft({ ...draft, starts_at })} placeholder="2026-12-01" />
          <Field label="يخلص (اختياري)" value={draft.ends_at} onChangeText={(ends_at) => setDraft({ ...draft, ends_at })} placeholder="2026-12-31" />

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: color.ink }}>الإعلان شغال</Text>
            <Toggle value={draft.is_active} onChange={(is_active) => setDraft({ ...draft, is_active })} />
          </View>

          <Btn label="احفظ" busy={busy === 'save'} onPress={() => save(draft)} />
          <Btn label="إلغاء" kind="secondary" onPress={() => setDraft(null)} />
        </Card>
      ) : null}
    </AdminShell>
  );
}
