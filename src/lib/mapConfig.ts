/**
 * إعدادات الخريطة: قالب الكروت ودالة البحث والإسناد — بتتقرا من السيرفر
 * (`map_config`) مش من الكود.
 *
 * ليه: شروط OSMF بتقول لازم نقدر نغيّر الخدمة أو نقفلها من غير تحديث للتطبيق.
 * وكان `tile.openstreetmap.de` مكتوب جوه الكود، والبحث بيروح لسيرفر برّه من
 * الكلاينت — يعني أي تغيير كان محتاج نسخة جديدة على أجهزة الناس.
 *
 * لو القراية فشلت، الخريطة بتفضل شغالة من غير كروت: شبكة + دبوس + لصق
 * إحداثيات. مفيش أي URL احتياطي مكتوب هنا عن قصد.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from './supabase';

export type MapConfig = {
  /** قالب فيه {z}/{x}/{y}. null معناها مفيش كروت. */
  tileUrl: string | null;
  maxZoom: number;
  attribution: string;
  attributionUrl: string;
  geocodeRpc: string;
};

const CACHE_KEY = 'zewoo.map.config.v1';

export const NO_TILES: MapConfig = {
  tileUrl: null,
  maxZoom: 19,
  attribution: '© OpenStreetMap contributors',
  attributionUrl: 'https://www.openstreetmap.org/copyright',
  geocodeRpc: 'search_map_places',
};

let cached: MapConfig | null = null;
let inflight: Promise<MapConfig> | null = null;

function fromRow(row: { tile_url?: string | null; max_zoom?: number | null; attribution?: string | null; attribution_url?: string | null; geocode_rpc?: string | null }): MapConfig {
  return {
    tileUrl: row.tile_url && row.tile_url.includes('{z}') ? row.tile_url : null,
    maxZoom: Number.isFinite(Number(row.max_zoom)) ? Number(row.max_zoom) : 19,
    attribution: row.attribution || NO_TILES.attribution,
    attributionUrl: row.attribution_url || NO_TILES.attributionUrl,
    geocodeRpc: row.geocode_rpc || NO_TILES.geocodeRpc,
  };
}

/** بيقرا الإعدادات مرة واحدة في الجلسة، وبيخزّن آخر نسخة على الجهاز. */
export async function loadMapConfig(): Promise<MapConfig> {
  if (cached) return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const { data, error } = await supabase.rpc('map_config');
      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row) throw new Error(error?.message ?? 'no config');
      cached = fromRow(row as never);
      AsyncStorage.setItem(CACHE_KEY, JSON.stringify(cached)).catch(() => undefined);
      return cached;
    } catch {
      // السيرفر ما ردّش: بنستخدم آخر نسخة محفوظة، ولو مفيش، بنشتغل من غير كروت.
      try {
        const raw = await AsyncStorage.getItem(CACHE_KEY);
        if (raw) {
          cached = fromRow(JSON.parse(raw));
          return cached;
        }
      } catch {
        undefined;
      }
      cached = NO_TILES;
      return cached;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** للاختبارات: بيمسح الذاكرة عشان القراية تتعاد. */
export function resetMapConfig(): void {
  cached = null;
  inflight = null;
}
