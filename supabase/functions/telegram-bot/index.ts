// Telegram webhook for the free support bot (@TalabkDelivery_bot).
//
// No model and no per-message cost: the message text goes to the bot_answer
// function in the database, which searches the written Arabic help library and
// returns the closest article's answer, or a hand-over to a human when nothing
// is close. When the article has a video clip attached in help_article_clips,
// the clip is sent with it. This function only verifies the caller, asks the
// database, and sends the answer back.
//
// It also links an ops chat: one of the two admin numbers opens the bot, presses
// the button and shares its own number, and the chat is stored against it so
// handoff notifications land here. Any other number is refused.
//
// Secrets (set with `supabase secrets set`, never in the repo):
//   TELEGRAM_BOT_TOKEN       the BotFather token
//   TELEGRAM_WEBHOOK_SECRET  the string passed to setWebhook as secret_token

const TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const SECRET = Deno.env.get('TELEGRAM_WEBHOOK_SECRET') ?? '';
const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const API = `https://api.telegram.org/bot${TOKEN}`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Answer = {
  answered: boolean;
  text: string;
  article_id?: number;
  score?: number;
  clip_url?: string | null;
  clip_caption?: string | null;
};

const LINK_ASK = 'عشان إشعارات الإدارة توصلك على تليجرام: دوس على الزرار اللي تحت وابعت رقمك.';
const LINK_KEYBOARD = {
  keyboard: [[{ text: 'ابعت رقمي', request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

async function rpc<T>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${name} ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

async function answer(chatId: number, text: string, who: string | null): Promise<Answer> {
  // bot_answer2: مقال قريب جداً، وبعدين بنك الردود، وبعدين مقال بعيد، وبعدين تحويل للإدارة
  return rpc<Answer>('bot_answer2', { p_chat_id: chatId, p_text: text, p_who: who, p_channel: 'telegram' });
}

async function send(chatId: number, text: string, replyMarkup?: unknown) {
  const res = await fetch(`${API}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
  });
  return { ok: res.ok, body: await res.text() };
}

// Telegram fetches the mp4 itself, so the clip costs nothing to host or send.
async function sendVideo(chatId: number, video: string, caption: string) {
  const res = await fetch(`${API}/sendVideo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, video, caption, supports_streaming: true }),
  });
  return { ok: res.ok, body: await res.text() };
}

/** حد بعت رقمه: بنربطه بس لو الرقم من أرقام الإدارة، وبس لو الرقم بتاعه هو. */
async function link(chatId: number, msg: any, who: string | null) {
  const contact = msg?.contact;
  const fromId = msg?.from?.id;
  const ownNumber = contact?.user_id != null && String(contact.user_id) === String(fromId);

  if (!ownNumber) {
    await send(chatId, 'ابعت رقمك إنت من الزرار، مش رقم حد تاني. دوس على «ابعت رقمي».', LINK_KEYBOARD);
    return json({ ok: true, link: 'not_self' });
  }

  const out = await rpc<{ ok: boolean; reason?: string; phone?: string }>('ops_telegram_link', {
    p_chat_id: chatId,
    p_phone: contact?.phone_number ?? '',
    p_name: who,
  });

  if (out?.ok) {
    await send(
      chatId,
      `تمام، رقمك ${out.phone} مربوط. أي حد يطلب يكلم حد هيوصلك إشعار هنا.`,
      { remove_keyboard: true },
    );
    return json({ ok: true, link: 'linked', phone: out.phone });
  }

  await send(
    chatId,
    'الرقم ده مش من أرقام الإدارة، فمش هربطه. لو عندك سؤال اكتبه عادي وأنا أرد.',
    { remove_keyboard: true },
  );
  return json({ ok: true, link: out?.reason ?? 'refused' });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });
  if (SECRET && req.headers.get('x-telegram-bot-api-secret-token') !== SECRET) {
    return json({ ok: false, error: 'bad secret' }, 401);
  }

  let update: any;
  try { update = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }

  const msg = update?.message ?? update?.edited_message ?? update?.channel_post;
  const chatId = msg?.chat?.id;
  if (typeof chatId !== 'number') return json({ ok: true, skipped: true });

  const who = [msg?.from?.first_name, msg?.from?.last_name].filter(Boolean).join(' ') || msg?.from?.username || null;

  try {
    // رقم اتبعت من الزرار: ده مسار الربط، مش سؤال.
    if (msg?.contact?.phone_number) return await link(chatId, msg, who);

    const text = typeof msg?.text === 'string' ? msg.text.trim() : '';
    if (!text) return json({ ok: true, skipped: true });

    if (text === '/start' || text.startsWith('/start ')) {
      const payload = text.split(/\s+/)[1] ?? '';
      if (payload === 'ops') {
        await send(chatId, LINK_ASK, LINK_KEYBOARD);
        return json({ ok: true, start: 'ops' });
      }
      const first = await answer(chatId, text, who);
      await send(chatId, first.text);
      // شات الإدارة بس هو اللي محتاج يشوف الزرار ده.
      const linked = await rpc<boolean>('ops_telegram_linked', { p_chat_id: chatId }).catch(() => false);
      if (!linked) await send(chatId, LINK_ASK, LINK_KEYBOARD);
      return json({ ok: true, start: 'plain', linked });
    }

    const reply = await answer(chatId, text, who);
    const sent = await send(chatId, reply.text);
    let video = null;
    if (reply.clip_url) video = (await sendVideo(chatId, reply.clip_url, reply.clip_caption ?? '')).ok;
    return json({ ok: true, asked: text, reply: reply.text, clip: reply.clip_url ?? null, sent: sent.ok, video });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
});
