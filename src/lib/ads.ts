import { supabase } from './supabase';

export type AdSlotKey =
  | 'home_carousel'
  | 'shop_list_top'
  | 'item_feed_top'
  | 'order_delivered'
  | 'courier_feed_top';

export type Ad = {
  id: string;
  media_type: 'image' | 'video';
  media_path: string;
  title: string | null;
  body: string | null;
  link_url: string | null;
  advertiser: string | null;
};

/** المساحة بترجع بس الإعلانات اللي المفروض تظهر دلوقتي. مقفولة أو فاضية = قايمة فاضية. */
export async function slotAds(key: AdSlotKey): Promise<Ad[]> {
  const { data, error } = await supabase.rpc('ad_slot', { p_key: key });
  if (error) throw error;
  return (data ?? []) as Ad[];
}

export function adMediaUrl(path: string): string {
  return supabase.storage.from('ads').getPublicUrl(path).data.publicUrl;
}

export async function trackAdView(id: string): Promise<void> {
  await supabase.rpc('ad_view', { p_ad: id });
}

export async function trackAdClick(id: string): Promise<void> {
  await supabase.rpc('ad_click', { p_ad: id });
}

export type OpsAd = {
  id: string;
  media_type: 'image' | 'video';
  media_path: string;
  title: string | null;
  body: string | null;
  link_url: string | null;
  advertiser: string | null;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  sort: number;
  views: number;
  clicks: number;
};

export type OpsAdSlot = {
  key: AdSlotKey;
  title_ar: string;
  note_ar: string | null;
  is_on: boolean;
  sort: number;
  ads_count: number;
  ads: OpsAd[];
};

export async function opsAdSlots(): Promise<OpsAdSlot[]> {
  const { data, error } = await supabase.rpc('ops_ad_slots');
  if (error) throw error;
  return (data ?? []) as OpsAdSlot[];
}

export async function opsSetAdSlot(key: AdSlotKey, on: boolean): Promise<void> {
  const { error } = await supabase.rpc('ops_set_ad_slot', { p_key: key, p_on: on });
  if (error) throw error;
}

export type AdInput = {
  id?: string | null;
  slot_key: AdSlotKey;
  media_type: 'image' | 'video';
  media_path: string;
  title?: string | null;
  body?: string | null;
  link_url?: string | null;
  advertiser?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  is_active?: boolean;
};

export async function opsSaveAd(ad: AdInput): Promise<string> {
  const { data, error } = await supabase.rpc('ops_save_ad', { p_ad: ad });
  if (error) throw error;
  return String(data);
}

export async function opsDeleteAd(id: string): Promise<void> {
  const { error } = await supabase.rpc('ops_delete_ad', { p_id: id });
  if (error) throw error;
}

export async function opsMoveAd(id: string, direction: -1 | 1): Promise<void> {
  const { error } = await supabase.rpc('ops_move_ad', { p_id: id, p_direction: direction });
  if (error) throw error;
}

/** فيديو الإعلان قصير وصغير بالسيف: أقصى ٢٠ ثانية و٨ ميجا. */
export const AD_VIDEO_MAX_SECONDS = 20;
export const AD_MEDIA_MAX_BYTES = 8 * 1024 * 1024;

export async function uploadAdMedia(uri: string, mediaType: 'image' | 'video'): Promise<string> {
  const response = await fetch(uri);
  const blob = await response.blob();
  if (blob.size > AD_MEDIA_MAX_BYTES) throw new Error('FILE_TOO_BIG');
  const type = blob.type || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg');
  const ext = type.includes('png')
    ? 'png'
    : type.includes('webm')
      ? 'webm'
      : type.includes('quicktime')
        ? 'mov'
        : type.includes('mp4')
          ? 'mp4'
          : mediaType === 'video'
            ? 'mp4'
            : 'jpg';
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from('ads').upload(path, blob, { contentType: type, upsert: false });
  if (error) throw error;
  return path;
}
