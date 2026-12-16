import { Platform } from 'react-native';

import { supabase } from './supabase';

export type PhotoFix = {
  image: string;
  width: number;
  height: number;
  bytes: number;
  steps: string[];
};

/**
 * الصورة بتتبعت لدالة السيرفر اللي بتقص وتظبط الإضاءة واللون، وبترجع جاهزة.
 * لو الدالة وقعت أو رفضت، بنكممّل بالصورة الأصلية بدل ما نوقف الشغل.
 */
export async function fixProductPhoto(uri: string): Promise<PhotoFix | null> {
  try {
    const base = process.env.EXPO_PUBLIC_SUPABASE_URL;
    const anon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    if (!base || !anon) return null;
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;

    const form = new FormData();
    if (Platform.OS === 'web') {
      const blob = await (await fetch(uri)).blob();
      form.append('image', blob, 'photo.jpg');
    } else {
      form.append('image', { uri, name: 'photo.jpg', type: 'image/jpeg' } as unknown as Blob);
    }

    const response = await fetch(`${base}/functions/v1/product-photo?size=800`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: anon },
      body: form,
    });
    const body = (await response.json()) as { ok?: boolean; image?: string; width?: number; height?: number; bytes?: number; steps?: string[] };
    if (!response.ok || !body.ok || !body.image) return null;
    return {
      image: body.image,
      width: body.width ?? 0,
      height: body.height ?? 0,
      bytes: body.bytes ?? 0,
      steps: body.steps ?? [],
    };
  } catch {
    return null;
  }
}
