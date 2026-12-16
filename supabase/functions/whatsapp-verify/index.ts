// WhatsApp webhook: number confirmation, ordering inside the conversation the
// customer opened, and the reply box the admin inbox uses.
//
// One function, three ways in:
//   GET  Meta verifies the endpoint once.
//   POST without an Authorization header: every inbound message and every
//        delivery receipt, signed with the app secret.
//   POST with a bearer token and {action: 'reply'}: a person answering from the
//        admin inbox. That path checks the token belongs to an ops account.
// It must be public, so it is deployed with verify_jwt = false; the signature
// check and the token check below are what make it trustworthy.
//
// Secrets (set with `supabase secrets set`, never in the repo):
//   WHATSAPP_VERIFY_TOKEN     the string typed into Meta's dashboard
//   WHATSAPP_APP_SECRET       the app secret used for the signature
//   WHATSAPP_PHONE_NUMBER_ID  the business number deliveries must arrive on
//   WHATSAPP_TOKEN            the system user token used to reply
//                             (the project already stores it as WHATSAPP_ACCESS_TOKEN;
//                             either name works, the code checks both)
//   SUPABASE_URL              the project URL (injected by Supabase)
//   SUPABASE_ANON_KEY         used to read the caller's token (injected by Supabase)
//   SUPABASE_SERVICE_ROLE_KEY service role, used for the ordering functions
//
// Only free-form replies are sent, and only as answers inside a conversation
// the customer started. No templates, nothing the business initiates.

import { plan } from './replybank.js';

const encoder = new TextEncoder();
const GRAPH = 'https://graph.facebook.com/v21.0';
const HUMAN = '01501600192';
const WEB = 'https://zewoo.pages.dev';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PHONE_NUMBER_ID = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID');
const WA_TOKEN_FROM_PRIMARY = Deno.env.get('WHATSAPP_TOKEN');
const WA_TOKEN_FROM_ACCESS = Deno.env.get('WHATSAPP_ACCESS_TOKEN');
const WA_TOKEN = WA_TOKEN_FROM_PRIMARY ?? WA_TOKEN_FROM_ACCESS;
const WA_TOKEN_SOURCE = WA_TOKEN_FROM_PRIMARY ? 'WHATSAPP_TOKEN' : WA_TOKEN_FROM_ACCESS ? 'WHATSAPP_ACCESS_TOKEN' : 'none';

type Row = { id: string; title: string; description?: string };
type Author = 'customer' | 'bot' | 'human';
type SendResult = { ok: boolean; status: number | null; wamid: string | null; error: string | null };

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extra },
  });
}

/** HMAC-SHA256 of the raw body, compared in constant time. */
async function validSignature(rawBody: Uint8Array, header: string | null, secret: string): Promise<boolean> {
  if (!header || !header.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, rawBody));
  const expected = Array.from(digest)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  const given = header.slice('sha256='.length).toLowerCase();
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

/** The message body without the code noise around it: "١٢٣٤٥٦" and "123456" both count. */
function findCode(text: string): string | null {
  const latin = text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  const match = latin.match(/(?:^|\D)(\d{6})(?!\d)/);
  return match ? match[1] : null;
}

function egp(cents: number): string {
  const pounds = Math.round((cents ?? 0) / 100);
  return `${pounds} جنيه`;
}

// ---------------------------------------------------------------- supabase rpc

async function rpc(name: string, args: Record<string, unknown>): Promise<any> {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('NO_CONFIG');
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify(args),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${name}: ${response.status} ${text.slice(0, 160)}`);
  return text ? JSON.parse(text) : null;
}

// ------------------------------------------------------------- the inbox record

/** Throwaway: one row per send attempt, so the result is readable from the database.
 *  Never stores the token: only how long it is, its first six characters, and which
 *  secret name it came from. Drop the table when this is understood. */
async function logSend(info: Record<string, unknown>): Promise<void> {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return;
  try {
    await fetch(`${url}/rest/v1/wa_debug`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(info),
    });
  } catch (_) {
    // logging must never be the reason a reply fails
  }
}

/** The durable record the admin inbox reads: one row per message, both ways.
 *  Returns who owns the conversation, so the bot knows whether to answer. */
async function logMessage(
  phone: string,
  direction: 'in' | 'out',
  author: Author,
  body: string | null,
  kind = 'text',
  wamid: string | null = null,
  name: string | null = null,
  error: string | null = null,
): Promise<{ handler: 'bot' | 'human' } | null> {
  try {
    return await rpc('wa_log_message', {
      p_phone: phone,
      p_direction: direction,
      p_author: author,
      p_body: body,
      p_kind: kind,
      p_wamid: wamid,
      p_name: name,
      p_error: error,
    });
  } catch (problem) {
    console.log(JSON.stringify({ wa: 'log-failed', message: String((problem as Error).message).slice(0, 200) }));
    return null;
  }
}

// ------------------------------------------------------------------- sending

/** What a person will actually read in the thread: the text, and the choices if it had any. */
function readableBody(payload: any): string {
  const main = payload?.text?.body ?? payload?.interactive?.body?.text ?? '';
  const options: string[] =
    payload?.interactive?.action?.buttons?.map((b: any) => b?.reply?.title).filter(Boolean) ??
    payload?.interactive?.action?.sections?.flatMap((s: any) => (s?.rows ?? []).map((r: any) => r?.title)).filter(Boolean) ??
    [];
  if (options.length === 0) return main;
  return `${main}\n${options.map((o) => `• ${o}`).join(' ')}`;
}

const payloadKind = (payload: any): string => (payload?.interactive ? 'interactive' : 'text');

async function send(to: string, payload: Record<string, unknown>, author: Author = 'bot'): Promise<SendResult> {
  const base = {
    to_phone: to,
    phone_number_id: PHONE_NUMBER_ID ?? null,
    token_len: WA_TOKEN ? WA_TOKEN.length : 0,
    token_prefix: WA_TOKEN ? WA_TOKEN.slice(0, 6) : null,
    body: `${WA_TOKEN_SOURCE}`,
  };

  if (!WA_TOKEN || !PHONE_NUMBER_ID) {
    await logSend({ ...base, status: null, ok: false, body: `no-send-token (${WA_TOKEN_SOURCE})` });
    console.log(JSON.stringify({ wa: 'no-send-token', to, source: WA_TOKEN_SOURCE }));
    await logMessage(to, 'out', author, readableBody(payload), payloadKind(payload), null, null, `no-send-token (${WA_TOKEN_SOURCE})`);
    return { ok: false, status: null, wamid: null, error: 'no-send-token' };
  }

  let status: number | null = null;
  let body = '';
  try {
    const response = await fetch(`${GRAPH}/${PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${WA_TOKEN}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, ...payload }),
    });
    status = response.status;
    body = (await response.text()).slice(0, 1500);
  } catch (error) {
    body = `FETCH_ERROR ${String((error as Error).message).slice(0, 300)}`;
  }

  const ok = status !== null && status >= 200 && status < 300;
  let wamid: string | null = null;
  let errorText: string | null = null;
  if (ok) {
    try {
      wamid = JSON.parse(body)?.messages?.[0]?.id ?? null;
    } catch (_) {
      wamid = null;
    }
  } else {
    try {
      const failure = JSON.parse(body)?.error;
      errorText = failure
        ? `${failure.code ?? ''} ${failure.title ?? failure.message ?? ''}`.trim().slice(0, 300)
        : body.slice(0, 200);
    } catch (_) {
      errorText = body.slice(0, 200);
    }
  }

  await logSend({ ...base, status, ok, body: `[${WA_TOKEN_SOURCE}] ${body}` });
  await logMessage(to, 'out', author, readableBody(payload), payloadKind(payload), wamid, null, errorText);
  if (!ok) {
    console.log(JSON.stringify({ wa: 'send-failed', to, status, source: WA_TOKEN_SOURCE, body: body.slice(0, 300) }));
  }
  return { ok, status, wamid, error: errorText };
}

const text = (to: string, body: string, author: Author = 'bot') =>
  send(to, { type: 'text', text: { body, preview_url: false } }, author);

/** Three buttons at most, which is Meta's limit. */
const buttons = (to: string, body: string, items: { id: string; title: string }[], author: Author = 'bot') =>
  send(
    to,
    {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: body },
        action: { buttons: items.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title.slice(0, 20) } })) },
      },
    },
    author,
  );

/** A list of up to ten rows, which is Meta's limit. */
const list = (to: string, body: string, button: string, rows: Row[], author: Author = 'bot') =>
  send(
    to,
    {
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: body },
        action: {
          button: button.slice(0, 20),
          sections: [{ title: 'الاختيارات', rows: rows.slice(0, 10).map((r) => ({ id: r.id, title: r.title.slice(0, 24), description: r.description?.slice(0, 72) })) }],
        },
      },
    },
    author,
  );

// -------------------------------------------------------------------- screens

async function mainMenu(to: string, name: string | null, body?: string): Promise<void> {
  const shops = await rpc('wa_shops', {});
  if (!Array.isArray(shops) || shops.length === 0) {
    await text(to, 'مفيش محلات مفتوحة دلوقتي. بنشتغل من ١٠ الصبح لـ ١٢ بالليل، جرب بعد شوية.');
    return;
  }
  const greeting = name ? `أهلاً ${name}،` : 'أهلاً،';
  await list(
    to,
    body ?? `${greeting} تحب تطلب من أنهي محل؟`,
    'اختار محل',
    shops.map((s: any) => ({ id: `shop:${s.id}`, title: s.name, description: s.category ?? undefined })),
  );
}

async function shopMenu(to: string, shopId: string): Promise<void> {
  const menu = await rpc('wa_shop_menu', { p_shop: shopId });
  const items = (menu?.items ?? []) as any[];
  if (items.length === 0) {
    await text(to, 'المحل ده مفيهوش أصناف متاحة دلوقتي. تحب تشوف محل تاني؟');
    await mainMenu(to, null);
    return;
  }
  await list(
    to,
    `منيو ${menu?.shop?.name ?? 'المحل'}: اختار اللي تحبه.`,
    'اختار صنف',
    items.map((i) => ({ id: `item:${i.id}`, title: i.name, description: egp(i.price_cents) })),
  );
}

async function showCart(to: string): Promise<void> {
  const cart = await rpc('wa_cart', { p_phone: to });
  const lines = (cart?.lines ?? []) as any[];
  if (lines.length === 0) {
    await text(to, 'السلة فاضية. تحب تطلب من محل تاني؟');
    await mainMenu(to, null);
    return;
  }
  const body = lines.map((l) => `• ${l.quantity} × ${l.name} = ${egp(l.line_total_cents)}`).join('\n');
  await buttons(to, `${body}\n\nالإجمالي: ${egp(cart.basket_total_cents)} (غير التوصيل)\nنكمل؟`, [
    { id: 'add', title: 'أضف تاني' },
    { id: 'address', title: 'العنوان' },
    { id: 'confirm', title: 'أكد الأوردر' },
  ]);
}

async function askAddress(to: string): Promise<void> {
  await text(to, 'ابعت عنوانك مكتوب، أو ابعت موقعك من زرار المرفق في واتساب (الموقع).');
}

/** سؤال ولا طلب، مش عنوان. الكلام اللي فيه كده ميتحفظش عنوان. */
const NOT_ADDRESS = [
  'ازاي', 'إزاي', 'فين', 'امتى', 'إمتى', 'امتي', 'كام', 'ليه', 'ممكن', 'عايز', 'عاوز',
  'عندكم', 'بتوصلوا', 'هل', 'ايه', 'إيه', 'ازود', 'اضيف', 'أضيف', 'اشيل', 'امسح', 'اغير',
  'الغوا', 'الغى', 'ألغى', 'شكوى', 'اشتكي', 'بكام', 'مش عارف', 'مش فاهم', '؟', '?',
];

/** علامات إن ده عنوان حقيقي: رقم، أو كلمة من كلمات الشوارع. */
const ADDRESS_WORDS = [
  'شارع', 'ش ', 'عمارة', 'عماره', 'برج', 'دور', 'شقة', 'شقه', 'بجوار', 'جنب', 'امام',
  'أمام', 'خلف', 'ميدان', 'كمبوند', 'حي ', 'حى ', 'منطقة', 'منطقه', 'طريق', 'محطة', 'محطه',
  'فيلا', 'بوابة', 'بوابه', 'علامة', 'علامه', 'مدرسة', 'مدرسه', 'مسجد', 'جامع', 'صيدلية',
];

function isAddressLike(raw: string): boolean {
  const value = String(raw ?? '').trim();
  if (value.length < 8) return false;
  if (NOT_ADDRESS.some((word) => value.includes(word))) return false;
  if (/\d/.test(value)) return true;
  if (ADDRESS_WORDS.some((word) => value.includes(word))) return true;
  return value.length >= 20;
}

const YES_WORDS = ['أيوه', 'ايوه', 'أيوة', 'ايوة', 'اه', 'أه', 'آه', 'تمام', 'ماشي', 'مظبوط', 'صح', 'اكيد', 'أكيد', 'ok', 'okay', 'yes'];
const NO_WORDS = ['لأ', 'لا', 'غلط', 'مش صح', 'no'];

/** كلمة لوحدها أو في أول الكلام، من غير ما نلخبط "أهلا" بأه. */
function startsWithWord(value: string, words: string[]): boolean {
  return words.some((word) => value === word || value.startsWith(`${word} `));
}

function isYes(raw: string): boolean {
  const value = String(raw ?? '').trim().replace(/[!.,،]+$/, '');
  return startsWithWord(value, YES_WORDS)
    || /(احفظه|احفظها|ايوه صح|أيوه صح|مظبوط كده)/.test(value);
}

function isNo(raw: string): boolean {
  const value = String(raw ?? '').trim().replace(/[!.,،]+$/, '');
  return startsWithWord(value, NO_WORDS) || /(مش صح|غلط|لأ مش|لا مش)/.test(value);
}

/** بيعرض العنوان اللي هيتحفظ ويستنى أيوه أو لأ. مبيحفظش حاجة لوحده. */
async function offerAddress(to: string, candidate: string): Promise<void> {
  const offer = await rpc('wa_address_offer', { p_phone: to, p_text: candidate });
  if (!offer?.ok) {
    await askAddress(to);
    return;
  }
  await buttons(to, `هحفظ العنوان كده:\n«${offer.text}»\nصح كده؟`, [
    { id: 'addr_yes', title: 'أيوه احفظه' },
    { id: 'addr_no', title: 'لأ، أكتبه تاني' },
  ]);
}

/** العميل وافق: بيتحفظ، وبنكمل للأوردر. */
async function acceptAddress(to: string): Promise<void> {
  const saved = await rpc('wa_address_take', { p_phone: to, p_accept: true });
  if (!saved?.ok) {
    await askAddress(to);
    return;
  }
  const cart = await rpc('wa_cart', { p_phone: to });
  const hasCart = (cart?.lines ?? []).length > 0;
  await text(to, `تمام، حفظت العنوان:\n${saved.text}`);
  if (!hasCart) return;
  await text(to, `الإجمالي ${egp(cart?.basket_total_cents ?? 0)} غير التوصيل.`);
  await buttons(to, 'أكد الأوردر؟', [
    { id: 'confirm', title: 'أكد الأوردر' },
    { id: 'cart', title: 'السلة' },
    { id: 'menu', title: 'القائمة' },
  ]);
}

/** العميل قال لأ: مفيش حفظ، ونسأله تاني. */
async function refuseAddress(to: string): Promise<void> {
  await rpc('wa_address_take', { p_phone: to, p_accept: false });
  await text(to, 'مفيش مشكلة، مش هحفظه. اكتب العنوان بالتفصيل: الشارع ورقم العمارة والدور.');
}

async function confirmOrder(to: string): Promise<void> {
  try {
    const order = await rpc('wa_confirm', { p_phone: to });
    await text(
      to,
      `تم يا فندم ✅\nرقم أوردرك ${order.code}\nالإجمالي ${egp(order.total_cents)} كاش عند الاستلام.\nلو عايز تعرف الأوردر فين، اكتب: الأوردر فين`,
    );
  } catch (error) {
    const message = String((error as Error).message ?? '');
    if (message.includes('EMPTY_CART')) {
      await text(to, 'السلة فاضية. نبدأ من الأول؟');
      await mainMenu(to, null);
      return;
    }
    if (message.includes('NO_ADDRESS')) {
      await askAddress(to);
      return;
    }
    console.log(JSON.stringify({ wa: 'confirm-failed', to, message: message.slice(0, 200) }));
    await text(to, 'حصلت مشكلة وأنا بسجل الأوردر. جرب تاني، أو اكتب: القائمة.');
  }
}

async function orderStatus(to: string): Promise<void> {
  const status = await rpc('wa_status', { p_phone: to });
  if (!status?.found) {
    await text(to, 'مفيش أوردر عندك لسه. تحب تطلب حاجة؟');
    await mainMenu(to, null);
    return;
  }
  const labels: Record<string, string> = {
    placed: 'وصل للمحل ومستني القبول',
    confirmed: 'المحل قبله وبيجهزه',
    ready: 'جاهز ومستني مندوب',
    on_the_road: 'المندوب في الطريق ليك',
    delivered: 'اتسلم',
    cancelled: 'اتلغى',
    failed: 'ماحصلش',
  };
  const state = labels[status.status] ?? status.status;
  const courier = status.courier_name ? `\nالمندوب: ${status.courier_name}` : '';
  await text(to, `أوردر ${status.code}: ${state}.${courier}`);
}

// --------------------------------------------------------------- reply values

/** الأرقام والمواعيد اللي الردود بتستخدمها، من الداتابيز. لو مش موجودة، الردود
 *  بتختار النسخة اللي من غير أرقام، فما ينفعش البوت يقول رقم غلط. */
async function replyValues(): Promise<Record<string, string>> {
  const values: Record<string, string> = { human: HUMAN, web: WEB };
  try {
    const zone = await rpc('wa_zone_info', {});
    if (zone?.name) values.zone = String(zone.name);
    if (zone?.opens_at && zone?.closes_at) values.hours = `${zone.opens_at} لـ ${zone.closes_at}`;
    if (zone?.base_fee_cents != null) values.base = String(Math.round(zone.base_fee_cents / 100));
    if (zone?.per_km_cents != null) values.per_km = String(Math.round(zone.per_km_cents / 100));
    if (zone?.min_fee_cents != null) values.min = String(Math.round(zone.min_fee_cents / 100));
    if (zone?.max_cash_basket_cents != null) values.cash_cap = String(Math.round(zone.max_cash_basket_cents / 100));
  } catch (_) {
    // لسه مفيش wa_zone_info: بنرد من غير أرقام لحد ما تتضاف
  }
  return values;
}

/** نفس العميل بياخد نفس النسخة من الرد في نفس اليوم، وبتتغير مع الأيام. */
function variantSeed(phone: string): number {
  let sum = 0;
  for (let i = 0; i < phone.length; i += 1) sum = (sum + phone.charCodeAt(i)) % 9973;
  return sum + Math.floor(Date.now() / 86400000);
}

/** المحادثة اللي محتاجة حد من الفريق: بتتفتح في طابور الأوبس، مش سطر في اللوج.
 *  لو الدالة لسه مش موجودة، بنسجل في اللوج عشان ما نضيعش التحويل. */
async function noteHandoff(phone: string, caseId: string, body: string): Promise<void> {
  try {
    await rpc('wa_handoff', { p_phone: phone, p_case: caseId, p_reason: body.slice(0, 300) });
  } catch (problem) {
    console.log(JSON.stringify({ wa: 'handoff-rpc-failed', message: String((problem as Error).message).slice(0, 160) }));
    await logSend({
      kind: 'handoff',
      to_phone: phone,
      phone_number_id: PHONE_NUMBER_ID ?? null,
      token_len: null,
      token_prefix: null,
      status: null,
      ok: true,
      body: `[HANDOFF ${caseId}] ${body.slice(0, 300)}`,
    });
  }
}

// --------------------------------------------------------------------- router

/** What the customer sent, as the admin inbox will read it. */
function inboundContent(message: any): { body: string; kind: string } {
  if (message?.location) {
    return {
      body: message.location.name ?? message.location.address ?? 'موقع',
      kind: 'location',
    };
  }
  const reply = message?.interactive?.button_reply ?? message?.interactive?.list_reply;
  if (reply) return { body: String(reply.title ?? ''), kind: 'interactive' };
  const plain = (message?.text?.body ?? message?.button?.text ?? '').trim();
  if (plain) return { body: plain, kind: 'text' };
  return { body: '', kind: String(message?.type ?? 'text') };
}

async function handleMessage(value: any, message: any): Promise<void> {
  const from: string = message?.from;
  if (!from) return;

  const profileName: string | null = value?.contacts?.[0]?.profile?.name ?? null;
  const inbound = inboundContent(message);

  // Store it first, so the inbox has the message even if the bot then falls over,
  // and so a conversation a person owns is never answered by the bot.
  const logged = await logMessage(from, 'in', 'customer', inbound.body, inbound.kind, message?.id, profileName);

  const session = await rpc('wa_session', { p_phone: from, p_name: profileName });

  const interactiveId: string | undefined =
    message?.interactive?.button_reply?.id ?? message?.interactive?.list_reply?.id;
  const bodyText: string = (message?.text?.body ?? message?.button?.text ?? '').trim();

  // التحقق من الرقم: إنه يكتب لنا من الرقم نفسه هو الدليل، مش الكود. بنجرّب
  // الراسل الأول (والدالة مفتوحة للسيرفس رول بس، لأن مطابقة الراسل لوحدها
  // تأكيد)، ولو مفيش بروفايل مطابق بنكممّل على مسار الكود القديم.
  try {
    const bySender = await rpc('confirm_number_by_sender', { p_phone: from });
    if (bySender?.ok) {
      console.log(JSON.stringify({ wa: 'confirm-sender', from, result: bySender }));
      return;
    }
    console.log(JSON.stringify({ wa: 'confirm-sender-miss', from, reason: bySender?.reason ?? null }));
  } catch (error) {
    // الدالة مش منشورة أو المفتاح مش سيرفس: منكسرش المسار، بنكممّل على الكود.
    console.log(JSON.stringify({ wa: 'confirm-sender-failed', from, error: String(error).slice(0, 200) }));
  }

  // A six digit code is the number-confirmation path, kept from before.
  if (bodyText) {
    const code = findCode(bodyText);
    if (code) {
      const waUserId = value?.contacts?.[0]?.user_id ?? from;
      const result = await rpc('confirm_number_from_whatsapp', {
        p_code: code,
        p_wa_user_id: waUserId,
        p_wamid: message?.id,
      });
      console.log(JSON.stringify({ wa: 'confirm-code', from, result }));
      return;
    }
  }

  // A person took this conversation over from the admin inbox: the bot says nothing.
  if (logged?.handler === 'human') {
    console.log(JSON.stringify({ wa: 'human-handles', from }));
    return;
  }

  if (message?.location) {
    await rpc('wa_set_address', {
      p_phone: from,
      p_text: message.location.name ?? message.location.address ?? null,
      p_lat: message.location.latitude,
      p_lng: message.location.longitude,
    });
    const cart = await rpc('wa_cart', { p_phone: from });
    const hasCart = (cart?.lines ?? []).length > 0;
    const located = plan('موقع', 'location', await replyValues(), { hasCart }, variantSeed(from));
    await text(from, located.reply || 'وصلني الموقع ✅');
    if (!hasCart) return;
    await text(
      from,
      `الإجمالي ${egp(cart?.basket_total_cents ?? 0)} غير التوصيل. أكد الأوردر؟`,
    );
    await buttons(from, 'تحب نكمل؟', [
      { id: 'confirm', title: 'أكد الأوردر' },
      { id: 'cart', title: 'السلة' },
      { id: 'menu', title: 'القائمة' },
    ]);
    return;
  }

  if (interactiveId) {
    const [kind, id] = interactiveId.split(':');
    if (kind === 'shop') return await shopMenu(from, id);
    if (kind === 'item') {
      const cart = await rpc('wa_add_item', { p_phone: from, p_product: id, p_qty: 1 });
      await text(from, `زوّدت ${cart?.lines?.at(-1)?.name ?? 'الصنف'} في السلة.`);
      await buttons(from, `الإجمالي ${egp(cart?.basket_total_cents ?? 0)} غير التوصيل.`, [
        { id: 'add', title: 'أضف تاني' },
        { id: 'cart', title: 'السلة' },
        { id: 'confirm', title: 'أكد الأوردر' },
      ]);
      return;
    }
    if (interactiveId === 'add') {
      if (session?.shop_id) return await shopMenu(from, session.shop_id);
      return await mainMenu(from, session?.name ?? null);
    }
    if (interactiveId === 'cart') return await showCart(from);
    if (interactiveId === 'address') return await askAddress(from);
    if (interactiveId === 'addr_yes') return await acceptAddress(from);
    if (interactiveId === 'addr_no') return await refuseAddress(from);
    if (interactiveId === 'confirm') return await confirmOrder(from);
    if (interactiveId === 'menu') return await mainMenu(from, session?.name ?? null);
  }

  if (bodyText === '0') {
    await rpc('wa_reset', { p_phone: from });
    return await mainMenu(from, session?.name ?? null);
  }

  // البنك هو اللي بيقرر: أنهي حالة، إيه الرد، وإيه الخطوة اللي بعدها.
  // (المفاتيح اللي فوق - الكود والموقع والأزرار - بتتنفذ قبله.)
  const values = await replyValues();
  const hit = plan(
    inbound.body,
    inbound.kind,
    values,
    { hasCart: (session?.cart?.length ?? 0) > 0 },
    variantSeed(from),
  );

  // العميل في خطوة تأكيد العنوان: أيوه أو لأ، وإلا الخطوة تتشال والرسالة تتعامل عادي.
  if (session?.step === 'address_confirm') {
    if (isYes(inbound.body)) return await acceptAddress(from);
    if (isNo(inbound.body)) return await refuseAddress(from);
    if (isAddressLike(inbound.body)) return await offerAddress(from, inbound.body);
    await rpc('wa_address_cancel', { p_phone: from });
  }

  if (hit.handoff) await noteHandoff(from, hit.caseId ?? 'none', inbound.body);

  // العميل فاتح سلة وكتب عنوانه: بيتحفظ عنوان، مش رد عادي.
  if (hit.action === 'address_save') {
    return await offerAddress(from, inbound.body);
  }

  if (hit.action === 'confirm') return await confirmOrder(from);
  if (hit.action === 'cart') return await showCart(from);
  if (hit.action === 'status') return await orderStatus(from);
  if (hit.action === 'address') {
    if (hit.reply) { await text(from, hit.reply); return; }
    return await askAddress(from);
  }
  if (hit.action === 'reset') {
    await rpc('wa_reset', { p_phone: from });
    return await mainMenu(from, session?.name ?? null);
  }

  if (!hit.reply) return await mainMenu(from, session?.name ?? null);
  await text(from, hit.reply);
  if (hit.action === 'menu') return await mainMenu(from, session?.name ?? null, 'المحلات المتاحة:');
}

// -------------------------------------------------------------- the reply box

/** The caller's token has to belong to an ops account; nothing else may send as the business. */
async function opsCaller(request: Request): Promise<{ id: string } | null> {
  const auth = request.headers.get('Authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? serviceKey;
  if (!url || !serviceKey || !anonKey) return null;

  const userResponse = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: auth } });
  if (!userResponse.ok) return null;
  const user = await userResponse.json().catch(() => null);
  if (!user?.id) return null;

  const roleResponse = await fetch(
    `${url}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=role`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
  );
  if (!roleResponse.ok) return null;
  const rows = await roleResponse.json().catch(() => null);
  if (!Array.isArray(rows) || rows[0]?.role !== 'ops') return null;
  return { id: user.id };
}

/** واتساب بيرجع كود إنجليزي جاف. اللي بيتعرض للإدارة جملة عربية بتقول إيه اللي حصل
 *  وإيه اللي يعمله، والكود الأصلي بيفضل موجود جنبها للفريق. */
function explainSendFailure(raw: string | null): { code: string | null; message: string } {
  const text = String(raw ?? '');
  const match = text.match(/\b(\d{3,6})\b/);
  const code = match ? match[1] : null;
  const words: Record<string, string> = {
    '131030': 'الرقم ده مش مسجّل على واتساب، فمفيش رسالة تتبعت له. في وضع الاختبار، الأرقام المسموح لها بس هي اللي متضافة على حساب واتساب.',
    '131026': 'واتساب رفض الرسالة: الرقم مش على واتساب أو مش قادر يستقبل دلوقتي.',
    '131047': 'عدّت ٢٤ ساعة على آخر رسالة من العميل، وواتساب مابيسمحش برسالة حرة بعد كده. استنى العميل يكتب تاني أو ابعت قالب.',
    '131042': 'حساب واتساب نفسه فيه مشكلة (الدفع أو الإعداد)، فلازم حد يظبطه من لوحة ميتا قبل أي رد.',
    '131031': 'حساب واتساب موقوف أو مقفول، فلازم حد يظبطه من لوحة ميتا.',
    '190': 'توكن واتساب انتهى. لازم يتجدد في إعدادات المشروع.',
    '100': 'واتساب رفض بيانات الرسالة نفسها.',
    '131000': 'واتساب وقع في النص. جرّب تاني بعد شوية.',
  };
  return {
    code,
    message: words[code ?? ''] ?? 'الرسالة مابعتتش من واتساب. جرّب تاني، ولو بتتكرر ابعت الكود اللي تحت للفريق.',
  };
}

async function handleReply(request: Request): Promise<Response> {
  const caller = await opsCaller(request);
  if (!caller) return json({ ok: false, reason: 'NOT_OPS' }, 401, CORS);

  let payload: any = null;
  try {
    payload = await request.json();
  } catch (_) {
    return json({ ok: false, reason: 'BAD_JSON' }, 400, CORS);
  }

  const phone = String(payload?.phone ?? '').replace(/[^0-9]/g, '');
  const body = String(payload?.text ?? '').trim();
  if (!phone || !body) return json({ ok: false, reason: 'MISSING' }, 400, CORS);
  if (body.length > 4000) return json({ ok: false, reason: 'TOO_LONG' }, 400, CORS);

  // A human message also parks the bot on that conversation, inside wa_log_message.
  const result = await send(phone, { type: 'text', text: { body, preview_url: false } }, 'human');
  if (result.ok) return json({ ok: true, wamid: result.wamid, error: null }, 200, CORS);

  const explained = explainSendFailure(result.error);
  return json(
    { ok: false, wamid: null, error: result.error, code: explained.code, message: explained.message },
    502,
    CORS,
  );
}

// ---------------------------------------------------------------------- entry

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { status: 200, headers: CORS });

  const url = new URL(request.url);

  if (request.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const expected = Deno.env.get('WHATSAPP_VERIFY_TOKEN');
    if (mode === 'subscribe' && expected && token === expected && challenge) {
      return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    return new Response('forbidden', { status: 403 });
  }

  if (request.method !== 'POST') return json({ ok: false, reason: 'METHOD' }, 405);

  // An admin reply arrives with a token; Meta never sends one.
  const authorization = request.headers.get('Authorization') ?? '';
  if (authorization.toLowerCase().startsWith('bearer ')) return await handleReply(request);

  const raw = new Uint8Array(await request.arrayBuffer());
  const secret = Deno.env.get('WHATSAPP_APP_SECRET');
  if (!secret) return json({ ok: false, reason: 'NO_SECRET' }, 500);
  if (!(await validSignature(raw, request.headers.get('x-hub-signature-256'), secret))) {
    return json({ ok: false, reason: 'BAD_SIGNATURE' }, 401);
  }

  let payload: any;
  try {
    payload = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return json({ ok: false, reason: 'BAD_JSON' });
  }

  const results: unknown[] = [];

  console.log(JSON.stringify({
    wa: 'in',
    changes: (payload?.entry ?? []).flatMap((e: any) => e?.changes ?? []).map((c: any) => ({
      field: c?.field,
      number: c?.value?.metadata?.phone_number_id,
      messages: (c?.value?.messages ?? []).length,
      statuses: (c?.value?.statuses ?? []).length,
    })),
  }));

  for (const entry of payload?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value ?? {};
      if (PHONE_NUMBER_ID && value?.metadata?.phone_number_id && value.metadata.phone_number_id !== PHONE_NUMBER_ID) {
        results.push({ ok: false, reason: 'OTHER_NUMBER' });
        continue;
      }
      for (const st of value?.statuses ?? []) {
        try {
          await logSend({
            kind: 'status',
            to_phone: st?.recipient_id ?? null,
            phone_number_id: value?.metadata?.phone_number_id ?? null,
            token_len: null,
            token_prefix: null,
            status: null,
            ok: ['sent', 'delivered', 'read'].includes(String(st?.status)),
            body: `[STATUS ${String(st?.status)}] ${JSON.stringify(st).slice(0, 1400)}`,
          });
        } catch (_) {
          // a status webhook must never break the handler
        }
        try {
          const failure = st?.errors?.[0];
          const note = failure ? `${failure.code ?? ''} ${failure.title ?? ''}`.trim() : null;
          await rpc('wa_set_message_status', {
            p_wamid: st?.id ?? null,
            p_status: String(st?.status ?? ''),
            p_error: note,
          });
        } catch (_) {
          // the receipt is a bonus; the message itself is already stored
        }
      }

      for (const message of value?.messages ?? []) {
        try {
          await handleMessage(value, message);
          results.push({ wamid: message?.id, ok: true });
        } catch (error) {
          console.log(JSON.stringify({ wa: 'handle-failed', wamid: message?.id, message: String((error as Error).message).slice(0, 200) }));
          results.push({ wamid: message?.id, ok: false });
        }
      }
    }
  }

  // Meta retries anything that is not a 200 for up to seven days.
  return json({ ok: true, results });
});
