// Messenger webhook for the free support bot on the زيو دليفري Facebook page.
//
// Same brain as the Telegram bot: no model and no per-message cost. The text
// goes to the bot_answer function in the database, which searches the written
// Arabic help library and returns the closest article's answer, or a hand-over
// to a human when nothing is close. This function only verifies the caller,
// asks the database, and sends the answer back through the Send API.
//
// NOT DEPLOYED YET. It needs a Page access token, which only the page owner can
// mint from his own Facebook login. See the notes at the bottom.
//
// Secrets (set with `supabase secrets set`, never in the repo):
//   MESSENGER_PAGE_TOKEN     long-lived Page access token for the زيو دليفري page
//   MESSENGER_VERIFY_TOKEN   any random string; the same one goes in the Meta
//                            app's webhook setup screen
//   MESSENGER_APP_SECRET     App Secret, used to check X-Hub-Signature-256

const TOKEN = Deno.env.get('MESSENGER_PAGE_TOKEN') ?? '';
const VERIFY = Deno.env.get('MESSENGER_VERIFY_TOKEN') ?? '';
const APP_SECRET = Deno.env.get('MESSENGER_APP_SECRET') ?? '';
const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const API = 'https://graph.facebook.com/v21.0/me/messages';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function signatureOk(raw: string, header: string | null): Promise<boolean> {
  if (!APP_SECRET) return true; // not configured yet: accept, the token still gates sending
  if (!header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(APP_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return header.slice(7) === hex;
}

type Answer = {
  answered: boolean;
  text: string;
  article_id?: number;
  score?: number;
  clip_url?: string | null;
  clip_caption?: string | null;
};

async function answer(chatId: number, text: string, who: string | null): Promise<Answer> {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/bot_answer`, {
    method: 'POST',
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_chat_id: chatId, p_text: text, p_who: who, p_channel: 'messenger' }),
  });
  if (!res.ok) throw new Error(`bot_answer ${res.status}: ${await res.text()}`);
  return (await res.json()) as Answer;
}

async function send(psid: string, message: Record<string, unknown>) {
  const res = await fetch(`${API}?access_token=${encodeURIComponent(TOKEN)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { id: psid }, messaging_type: 'RESPONSE', message }),
  });
  return { ok: res.ok, body: await res.text() };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  // Meta's one-time webhook verification.
  if (req.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge') ?? '';
    if (mode === 'subscribe' && VERIFY && token === VERIFY) {
      return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    return json({ ok: false, error: 'bad verify token' }, 403);
  }

  const raw = await req.text();
  if (!(await signatureOk(raw, req.headers.get('x-hub-signature-256')))) {
    return json({ ok: false, error: 'bad signature' }, 401);
  }

  let body: any;
  try { body = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad json' }, 400); }

  const events = body?.entry?.flatMap((e: any) => e?.messaging ?? []) ?? [];
  const results: any[] = [];

  for (const ev of events) {
    const text = typeof ev?.message?.text === 'string' ? ev.message.text.trim() : '';
    const psid = ev?.sender?.id;
    if (!text || !psid || ev?.message?.is_echo) continue;

    try {
      const reply = await answer(Number(psid) || 0, text, null);
      const sent = await send(String(psid), { text: reply.text });
      let video = null;
      if (reply.clip_url) {
        const r = await send(String(psid), {
          attachment: { type: 'video', payload: { url: reply.clip_url, is_reusable: true } },
        });
        video = r.ok;
      }
      results.push({ asked: text, reply: reply.text, clip: reply.clip_url ?? null, sent: sent.ok, video });
    } catch (err) {
      results.push({ asked: text, error: String(err) });
    }
  }

  return json({ ok: true, handled: results.length, results });
});

// What the page owner has to do himself (needs his own Facebook login):
//   1. A Facebook page for زيو دليفري must exist and be published.
//   2. developers.facebook.com -> Create app -> type Business -> add the
//      Messenger product.
//   3. Connect the page to the app and copy a long-lived Page access token.
//   4. Set the webhook URL to
//      https://jgodjcugfzwrxhunvwof.supabase.co/functions/v1/messenger-webhook
//      with the same MESSENGER_VERIFY_TOKEN, and subscribe to `messages`.
//   5. While the app is in development mode only admins/testers can message the
//      page; reaching the public needs the app switched to Live and the
//      pages_messaging permission approved in App Review.
