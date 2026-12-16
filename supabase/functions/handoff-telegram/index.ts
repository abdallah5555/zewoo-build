// بتفضّي طابور إشعارات الإدارة على تليجرام (ops_tg_outbox) وتبعتهم بالترتيب.
//
// الداتابيز بتحط رسالة في الطابور مع كل رسالة عميل وهو في تحويل مفتوح، وبتنادي الدالة دي.
// الدالة بتقفل الشات (ops_tg_drain) عشان واحد بس يصرف، وبعدين بتاخد أقدم رسالة، تبعتها،
// تعلّمها، وتكرر. كده الرسايل بتوصل بترتيبها ومفيش واحدة بتتخطى التانية.
//
// Secrets (project-level, never in the repo):
//   TELEGRAM_BOT_TOKEN     توكن البوت
//   HANDOFF_HOOK_SECRET    السر المشترك مع الداتابيز

const TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const HOOK = Deno.env.get('HANDOFF_HOOK_SECRET') ?? '';
const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const API = `https://api.telegram.org/bot${TOKEN}`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Chat = { chat_id: number };
type Row = { id: number; body: string };

async function rpc<T>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name} ${res.status}: ${text.slice(0, 200)}`);
  // الدوال اللي بترجع void بترجع جسم فاضي، وده مش JSON.
  if (!text) return null as T;
  try { return JSON.parse(text) as T; } catch { return null as T; }
}

async function sendOnce(chatId: number, body: string, html: boolean) {
  const res = await fetch(`${API}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: body,
      disable_web_page_preview: true,
      ...(html ? { parse_mode: 'HTML' } : {}),
    }),
  });
  const payload = await res.text();
  if (res.ok) {
    let messageId: number | null = null;
    try { messageId = (JSON.parse(payload)?.result?.message_id ?? null) as number | null; } catch { /* ignore */ }
    return { ok: true, message_id: messageId, error: null as string | null, html };
  }
  return { ok: false, message_id: null as number | null, error: payload.slice(0, 200) as string | null, html };
}

/** الرسالة بتتبعت HTML عشان اللينك يطلع على شكل زرار. لو تليجرام رفض الشكل، بتبعت نص عادي
 *  من غير تاجات، أحسن من إن الرسالة تضيع. */
async function send(chatId: number, body: string) {
  const first = await sendOnce(chatId, body, true);
  if (first.ok) return first;
  const plain = body.replace(/<[^>]+>/g, '');
  const second = await sendOnce(chatId, plain, false);
  return second.ok ? second : first;
}

/** واحد بس بيصرف على الشات. اللي بيلاقيه مشغول بيخرج، واللي شغال بيكمل لحد ما الطابور يفضى. */
async function drainChat(chatId: number) {
  const sent: { id: number; ok: boolean; message_id: number | null; html?: boolean }[] = [];

  for (let round = 0; round < 20; round++) {
    const started = await rpc<boolean>('ops_tg_start_drain', { p_chat_id: chatId });
    if (!started) return { chat_id: chatId, busy: true, sent };

    try {
      for (let i = 0; i < 100; i++) {
        const rows = await rpc<Row[] | Row | null>('ops_tg_claim', { p_chat_id: chatId });
        const row = Array.isArray(rows) ? rows[0] : rows;
        if (!row?.id) break;

        const result = await send(chatId, row.body);
        await rpc('ops_tg_mark', {
          p_id: row.id,
          p_telegram_id: result.message_id,
          p_error: result.error,
        });
        sent.push({ id: row.id, ok: result.ok, message_id: result.message_id, html: result.html });
      }
    } finally {
      // القفل يتفك مهما حصل، وإلا الشات يقعد مستني ٩٠ ثانية.
      await rpc('ops_tg_end_drain', { p_chat_id: chatId }).catch(() => undefined);
    }

    const pending = await rpc<number>('ops_tg_pending', { p_chat_id: chatId });
    if (!pending) return { chat_id: chatId, sent };
  }

  return { chat_id: chatId, sent, note: 'stopped after 20 rounds' };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });
  if (!HOOK || req.headers.get('x-handoff-hook') !== HOOK) {
    return json({ ok: false, error: 'bad hook' }, 401);
  }
  if (!TOKEN) return json({ ok: false, error: 'no bot token' }, 500);

  let body: { drain?: boolean };
  try { body = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
  if (!body?.drain) return json({ ok: false, error: 'nothing to do' }, 400);

  try {
    const res = await fetch(`${SB_URL}/rest/v1/ops_telegram_chats?select=chat_id`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    });
    if (!res.ok) throw new Error(`chats ${res.status}: ${await res.text()}`);
    const chats = (await res.json()) as Chat[];

    // مفيش شات مربوط: مفيش رسالة، ومفيش خطأ.
    if (!chats.length) return json({ ok: true, chats: 0 });

    const results = [];
    for (const chat of chats) results.push(await drainChat(chat.chat_id));
    return json({ ok: true, chats: chats.length, results });
  } catch (err) {
    return json({ ok: false, error: String(err).slice(0, 300) }, 500);
  }
});
