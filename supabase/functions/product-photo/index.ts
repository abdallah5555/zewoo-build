// إصلاح صورة الصنف: قص مربع، مقاس الكارت، مستويات، توازن لون.
//
// كل الحساب هنا جوه الدالة، مفيش أي خدمة خارجية ومفيش أي موديل مدفوع: فك ترميز
// JPEG/PNG، شغل البكسل، وترميز JPEG تاني. الصورة بترجع للعميل كـ data URL
// عشان التطبيق يعرض قبل/بعد قبل ما يحفظ أي حاجة.
//
// الطلب:  POST /functions/v1/product-photo
//         Authorization: Bearer <جلسة المستخدم>
//         Content-Type: multipart/form-data، فيه حقل اسمه image (ملف JPG أو PNG)
//         اختياري: ?size=800 (بين 400 و 1200)
//
// الرد:   { ok: true, image: "data:image/jpeg;base64,…", width, height, bytes,
//           source: { width, height, bytes, type }, steps: [...] }
//         أو { ok: false, code: "…", message: "…" } مع كود HTTP مناسب.
//
// لازم يكون مسجّل دخول وصاحب محل: الدور في profiles لازم يكون shop، ولازم صف في
// shop_members بـ is_owner = true. الرفع نفسه مابيتخزنش: الدالة بترجع الصورة،
// والتطبيق هو اللي بيحفظها في مكانها بعد ما الشخص يوافق.

import { decode as decodeJpeg, encode as encodeJpeg } from 'npm:jpeg-js@0.4.4';
import { decode as decodePng } from 'npm:fast-png@6.2.0';

import { fixProductPhoto, type Raster } from './image.ts';

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const MAX_PIXELS = 24_000_000;
const DEFAULT_SIZE = 800;
const MIN_SIZE = 400;
const MAX_SIZE = 1200;
const JPEG_QUALITY = 88;

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function fail(status: number, code: string, message: string): Response {
  return json({ ok: false, code, message }, status);
}

type PngLike = {
  width: number;
  height: number;
  depth: number;
  channels: number;
  data: Uint8Array | Uint16Array;
};

/** PNG بيوصل بـ ١ أو ٣ أو ٤ قنوات، وأحياناً ١٦ بت. بنوحّده كله RGBA ٨ بت. */
function pngToRaster(png: PngLike): Raster {
  const { width, height, channels } = png;
  const src = png.data;
  const scale = png.depth === 16 ? 1 / 257 : 1;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const p = i * channels;
    const o = i * 4;
    if (channels === 1 || channels === 2) {
      const g = src[p] * scale;
      out[o] = g;
      out[o + 1] = g;
      out[o + 2] = g;
      out[o + 3] = channels === 2 ? src[p + 1] * scale : 255;
    } else {
      out[o] = src[p] * scale;
      out[o + 1] = src[p + 1] * scale;
      out[o + 2] = src[p + 2] * scale;
      out[o + 3] = channels === 4 ? src[p + 3] * scale : 255;
    }
  }
  return { data: out, width, height };
}

/** نوع الصورة من أول بايتات، مش من الـ content-type اللي الطالب كتبه. */
function sniff(bytes: Uint8Array): 'jpeg' | 'png' | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (
    bytes.length > 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  return null;
}

async function requireShopOwner(request: Request): Promise<Response | null> {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const auth = request.headers.get('Authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ')) {
    return fail(401, 'NOT_SIGNED_IN', 'لازم تسجل دخول الأول.');
  }

  const userResponse = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: auth },
  });
  if (!userResponse.ok) {
    return fail(401, 'NOT_SIGNED_IN', 'جلستك انتهت، سجّل دخول تاني.');
  }
  const user = (await userResponse.json()) as { id?: string };
  if (!user?.id) {
    return fail(401, 'NOT_SIGNED_IN', 'جلستك انتهت، سجّل دخول تاني.');
  }

  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const profileResponse = await fetch(
    `${url}/rest/v1/profiles?id=eq.${user.id}&select=role&limit=1`,
    { headers },
  );
  const profiles = profileResponse.ok
    ? ((await profileResponse.json()) as { role?: string }[])
    : [];
  if (profiles[0]?.role !== 'shop') {
    return fail(403, 'NOT_SHOP_OWNER', 'الخدمة دي لصاحب المحل بس.');
  }

  const memberResponse = await fetch(
    `${url}/rest/v1/shop_members?profile_id=eq.${user.id}&is_owner=eq.true&select=shop_id&limit=1`,
    { headers },
  );
  const members = memberResponse.ok ? ((await memberResponse.json()) as unknown[]) : [];
  if (!members.length) {
    return fail(403, 'NOT_SHOP_OWNER', 'الخدمة دي لصاحب المحل بس.');
  }

  return null;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (request.method !== 'POST') {
    return fail(405, 'METHOD_NOT_ALLOWED', 'الطلب لازم يكون POST.');
  }

  const started = Date.now();

  const denied = await requireShopOwner(request);
  if (denied) return denied;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, 'BAD_FORM', 'الطلب مش مفهوم، ابعت الصورة في حقل اسمه image.');
  }

  const file = form.get('image');
  if (!(file instanceof File)) {
    return fail(400, 'NO_IMAGE', 'مفيش صورة في الطلب.');
  }
  if (file.size === 0) return fail(400, 'NO_IMAGE', 'الملف فاضي.');
  if (file.size > MAX_UPLOAD_BYTES) {
    return fail(413, 'TOO_LARGE', 'الصورة كبيرة أوي، أقصى حجم ١٢ ميجا.');
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) {
    return fail(415, 'UNSUPPORTED_TYPE', 'الصيغة مش مدعومة، ابعت صورة JPG أو PNG.');
  }

  let raster: Raster;
  try {
    if (kind === 'jpeg') {
      const decoded = decodeJpeg(bytes, { useTArray: true, formatAsRGBA: true }) as {
        width: number;
        height: number;
        data: Uint8Array;
      };
      raster = {
        data: new Uint8ClampedArray(decoded.data.buffer, decoded.data.byteOffset, decoded.data.length),
        width: decoded.width,
        height: decoded.height,
      };
    } else {
      raster = pngToRaster(decodePng(bytes) as unknown as PngLike);
    }
  } catch {
    return fail(422, 'DECODE_FAILED', 'الصورة باينة تالفة، جرّب صورة تانية.');
  }

  if (!raster.width || !raster.height) {
    return fail(422, 'DECODE_FAILED', 'الصورة باينة تالفة، جرّب صورة تانية.');
  }
  if (raster.width * raster.height > MAX_PIXELS) {
    return fail(413, 'TOO_MANY_PIXELS', 'أبعاد الصورة كبيرة أوي، صوّرها من بعيد شوية أو صغّرها.');
  }

  const requested = Number(new URL(request.url).searchParams.get('size') ?? DEFAULT_SIZE);
  const target = Number.isFinite(requested)
    ? Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(requested)))
    : DEFAULT_SIZE;

  const { image, steps } = fixProductPhoto(raster, target);

  const encoded = encodeJpeg(
    { data: image.data as unknown as Uint8Array, width: image.width, height: image.height },
    JPEG_QUALITY,
  ) as { data: Uint8Array };

  const base64 = base64FromBytes(encoded.data);
  const ms = Date.now() - started;

  return json({
    ok: true,
    image: `data:image/jpeg;base64,${base64}`,
    width: image.width,
    height: image.height,
    bytes: encoded.data.length,
    quality: JPEG_QUALITY,
    source: {
      width: raster.width,
      height: raster.height,
      bytes: bytes.length,
      type: kind,
    },
    steps,
    ms,
  });
});

/** ترميز base64 من غير أي مكتبة: Deno عنده btoa، بس محتاج نص، وده بيفتح الذاكرة مرتين. */
function base64FromBytes(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
