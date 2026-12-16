// دفع إشعارات مباشرة لـFCM v1 من غير Expo في السكة.
//
// ليه: Expo كان بيقبل الرسالة ويرجّع 200 وبعدين يفشل في التسليم لأن مشروع
// Expo مالوش بيانات FCM للموبايل بتاعنا. الرسالة كانت بتضيع في النص والدنيا
// كلها شكلها سليمة. هنا بنكلم جوجل على طول بمفتاح الخدمة اللي في الأسرار.
//
// السر: FCM_SERVICE_ACCOUNT = محتوى ملف service account كامل (JSON) كسطر واحد
// في أسرار الدالة. مفيش مفتاح في الريبو ولا في الهجرة ولا في اللوج.
//
// النداء جاي من الدالة `_fcm_send` في الداتابيز بـpg_net، ومحمي بـ
// PUSH_FUNCTION_SECRET (سر تاني، في الأسرار وفي الـvault على ناحية الداتابيز).
//
// مفيش مكتبات: بنكلم PostgREST وFCM بـfetch على طول، عشان أي فشل يبان في
// الرد بدل ما يبقى 500 ساكت.

type ServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

type Payload = {
  profiles?: string[];
  tokens?: string[];
  title: string;
  body: string;
  data?: Record<string, string>;
  channel?: string;
};

type Outcome = { ok: boolean; status: number; code?: string | null; message?: string | null; name?: string };

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

function b64url(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToKey(pem: string): ArrayBuffer {
  const body = pem
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replace(/\s+/g, '');
  const raw = atob(body);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

/** توكن وصول من جوجل، ومحفوظ في الذاكرة لحد ما يقرب يخلص. */
let cached: { token: string; expiresAt: number } | null = null;

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.expiresAt - 60 > now) return cached.token;

  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signingInput = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToKey(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  );
  const jwt = `${signingInput}.${b64url(new Uint8Array(signature))}`;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(`OAUTH_${res.status}:${json.error ?? ''}:${json.error_description ?? ''}`);
  }
  cached = { token: json.access_token, expiresAt: now + (json.expires_in ?? 3600) };
  return cached.token;
}

async function sendOne(sa: ServiceAccount, token: string, p: Payload): Promise<Outcome> {
  const at = await accessToken(sa);
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: p.title, body: p.body },
        android: {
          priority: 'high',
          notification: {
            channel_id: p.channel ?? 'orders',
            sound: 'default',
            // أيقونة الإشعار الصغيرة لازم تبقى اسم drawable جوه الـAPK، مش مسار.
            // expo-notifications بيسجّل الأيقونة البيضا على شفاف بالاسم ده من
            // إعدادات app.json. من غيرها أندرويد بيرسم مربع رمادي: الأيقونة
            // الملونة مش مقبولة كأيقونة إشعار.
            icon: 'notification_icon',
            color: '#BE3B29',
          },
        },
        data: p.data ?? {},
      },
    }),
  });
  const text = await res.text();
  if (res.ok) {
    let name: string | undefined;
    try {
      name = (JSON.parse(text) as { name?: string }).name;
    } catch {
      name = undefined;
    }
    return { ok: true, status: res.status, name };
  }
  let code: string | undefined;
  let message: string | undefined;
  try {
    const parsed = JSON.parse(text) as { error?: { status?: string; message?: string; details?: { errorCode?: string }[] } };
    code = parsed.error?.details?.[0]?.errorCode ?? parsed.error?.status;
    message = parsed.error?.message;
  } catch {
    message = text.slice(0, 300);
  }
  return { ok: false, status: res.status, code, message };
}

// ---- PostgREST على طول، من غير مكتبة ----

function dbHeaders(): Record<string, string> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
}

async function tokensFor(profiles: string[]): Promise<{ profile_id: string; token: string }[]> {
  const base = Deno.env.get('SUPABASE_URL') ?? '';
  const list = profiles.map((p) => `"${p}"`).join(',');
  const url = `${base}/rest/v1/push_tokens?select=profile_id,token&profile_id=in.(${encodeURIComponent(list)})`;
  const res = await fetch(url, { headers: dbHeaders() });
  const text = await res.text();
  if (!res.ok) throw new Error(`TOKEN_LOOKUP_${res.status}:${text.slice(0, 200)}`);
  return JSON.parse(text) as { profile_id: string; token: string }[];
}

async function writeLog(row: Record<string, unknown>): Promise<void> {
  const base = Deno.env.get('SUPABASE_URL') ?? '';
  const res = await fetch(`${base}/rest/v1/push_delivery_log`, {
    method: 'POST',
    headers: { ...dbHeaders(), Prefer: 'return=minimal' },
    body: JSON.stringify(row),
  });
  if (!res.ok) {
    const t = await res.text();
    console.error('LOG_INSERT_FAILED', res.status, t.slice(0, 200));
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });

    const secret = Deno.env.get('PUSH_FUNCTION_SECRET') ?? '';
    if (!secret || req.headers.get('x-push-secret') !== secret) {
      return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
    }

    let payload: Payload;
    try {
      payload = (await req.json()) as Payload;
    } catch {
      return json({ ok: false, error: 'BAD_JSON' }, 400);
    }

    const saRaw = Deno.env.get('FCM_SERVICE_ACCOUNT');
    if (!saRaw) return json({ ok: false, error: 'NO_SERVICE_ACCOUNT' }, 500);
    let sa: ServiceAccount;
    try {
      sa = JSON.parse(saRaw) as ServiceAccount;
    } catch {
      return json({ ok: false, error: 'BAD_SERVICE_ACCOUNT' }, 500);
    }

    const rows: { profile_id: string | null; token: string }[] = [];
    if (payload.profiles && payload.profiles.length > 0) {
      try {
        for (const r of await tokensFor(payload.profiles)) rows.push({ profile_id: r.profile_id, token: r.token });
      } catch (e) {
        return json({ ok: false, error: 'TOKEN_LOOKUP', message: (e as Error).message.slice(0, 300) }, 500);
      }
    }
    for (const t of payload.tokens ?? []) if (t) rows.push({ profile_id: null, token: t });

    if (rows.length === 0) return json({ ok: true, sent: 0, failed: 0, note: 'NO_TOKENS' });

    const results: (Outcome & { profile_id: string | null; token: string })[] = [];
    for (const row of rows) {
      // توكنات Expo القديمة مش صالحة لجوجل: بنسجّلها كفشل واضح بدل ما نبعت ونستنى.
      const isGoogle = !row.token.startsWith('ExponentPushToken');
      const outcome: Outcome = isGoogle
        ? await sendOne(sa, row.token, payload).catch((e: Error) => ({
            ok: false,
            status: 0,
            code: 'EXCEPTION',
            message: String(e?.message ?? e).slice(0, 300),
          }))
        : { ok: false, status: 0, code: 'NOT_A_GOOGLE_TOKEN', message: 'the app has not registered its FCM device token yet' };

      results.push({ ...row, ...outcome });

      // كل محاولة بتتكتب: الفشل الساكت هو المرض اللي احنا فيه.
      await writeLog({
        profile_id: row.profile_id,
        token_tail: row.token.slice(-8),
        ok: outcome.ok,
        http_status: outcome.status,
        error_code: outcome.code ?? null,
        error_message: outcome.message ?? null,
        title: payload.title,
        body: payload.body,
      });
    }

    const sent = results.filter((r) => r.ok).length;
    return json({ ok: sent > 0, sent, failed: results.length - sent, results });
  } catch (e) {
    const err = e as Error;
    return json({ ok: false, error: 'UNCAUGHT', message: String(err?.message ?? err).slice(0, 400), stack: (err?.stack ?? '').slice(0, 400) }, 500);
  }
});
