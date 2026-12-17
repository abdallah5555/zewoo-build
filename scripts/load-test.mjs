#!/usr/bin/env node
/**
 * اختبار حمل حقيقي على السيرفر: بيحوّل الدخول لعملاء حقيقيين (حسابات تجربة)،
 * وبيرمي أوردرات متزامنة على نفس المحل عبر PostgREST — نفس المسار اللي التطبيق
 * بيستخدمه، مش إدخال في الداتابيز على طول.
 *
 * الاستخدام:
 *   node scripts/load-test.mjs wave1      # ٥٠ أوردر في نفس اللحظة على محل واحد
 *   node scripts/load-test.mjs wave2      # ٥ محلات × ١٠ أوردر في نفس اللحظة
 *   node scripts/load-test.mjs repeat     # نفس الخمسين تاني على نفس المحل
 *
 * كل أوردر بيتسجل في /tmp/load-orders.jsonl (الرقم، العميل، المحل، الوقت، كود
 * الرد) عشان يتشالوا مرة واحدة بعدين.
 */
import fs from 'node:fs';

const URL_BASE = process.env.SUPA_URL || 'https://jgodjcugfzwrxhunvwof.supabase.co';
const ANON =
  process.env.SUPA_ANON ||
  'sb_publishable_51PtwhwfjY_6ng-M-TymnA_28Y_Ayxr';
const PASSWORD = process.env.LOAD_PASSWORD || 'QaTest1234';
const LOG = process.env.LOAD_LOG || '/tmp/load-orders.jsonl';

// trim مهم: قوايم الـworkflow متكسّرة على أسطر، والمسافة بعد الفاصلة كانت
// بتخلي الـuuid غلط (PostgREST بيرد 22P02) والمحل يرجع أصناف فاضية.
const CUSTOMERS = (process.env.LOAD_CUSTOMERS || '')
  .split(',')
  .map((v) => v.trim())
  .filter(Boolean);
const SHOP_IDS = (process.env.LOAD_SHOPS || '')
  .split(',')
  .map((v) => v.trim())
  .filter(Boolean);

/** الإيميل الداخلي اللي التطبيق بيدخل بيه من رقم التليفون. */
function loginEmail(phone) {
  let digits = String(phone).replace(/[^0-9]/g, '');
  // 01099000101 → 201099000101: نفس اللي normalizePhone بيعمله في التطبيق.
  if (digits.startsWith('0')) digits = `20${digits.slice(1)}`;
  return `p${digits}@phone.delivery.app`;
}

const TOKEN_CACHE = '/tmp/load-tokens.json';
let cache = {};
try { cache = JSON.parse(fs.readFileSync(TOKEN_CACHE, 'utf8')) || {}; } catch { cache = {}; }
function saveCache() { try { fs.writeFileSync(TOKEN_CACHE, JSON.stringify(cache)); } catch {} }

function roleOf(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return { role: payload?.user_metadata?.role ?? null, exp: (payload?.exp ?? 0) * 1000 };
  } catch { return { role: null, exp: 0 }; }
}

async function signIn(phone) {
  const started = Date.now();
  const hit = cache[phone];
  if (hit?.token) {
    const meta = roleOf(hit.token);
    if (meta.role === 'customer' && meta.exp > Date.now() + 120000) {
      return { phone, token: hit.token, role: 'customer', ms: 0 };
    }
  }
  const res = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'content-type': 'application/json' },
    body: JSON.stringify({ email: loginEmail(phone), password: PASSWORD }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new Error(`sign-in ${phone}: ${res.status} ${body.error_description || body.msg || ''}`);
  }
  // الدور من جوه التوكن نفسه: توكن محل/مندوب في قايمة العملاء بيخلّي الطلب
  // يرجع ONLY_CUSTOMERS_CAN_ORDER، وده بيضيّع خانة من الخمسين في كل جلسة.
  let role = null;
  try {
    const payload = JSON.parse(Buffer.from(body.access_token.split('.')[1], 'base64url').toString('utf8'));
    role = payload?.user_metadata?.role ?? null;
  } catch {}
  if (role === 'customer') {
    const meta = roleOf(body.access_token);
    cache[phone] = { token: body.access_token, exp: meta.exp };
    saveCache();
  }
  return { phone, token: body.access_token, role, ms: Date.now() - started };
}

function record(row) {
  fs.appendFileSync(LOG, `${JSON.stringify(row)}\n`);
}

// الأصناف بتتجاب من السيرفر وقت التشغيل، مش من ملف محلي: الجلسة بتشتغل على
// GitHub Actions ومفيش عندها /tmp بتاعنا. (كان ده سبب فشل أول جلسة حقيقية.)
const PRODUCT_CACHE = new Map();
async function productsFor(shopId, token) {
  const cacheKey = `${shopId}|${token ? 'auth' : 'anon'}`;
  if (PRODUCT_CACHE.has(cacheKey)) return PRODUCT_CACHE.get(cacheKey);
  const url = `${URL_BASE}/rest/v1/products?shop_id=eq.${shopId}&is_available=is.true&select=id,price_cents&order=name`;
  let last = { status: 0, text: 'مفيش رد' };
  // تحت الحمل بترجع ٤٢٩/٥٠٣/٥٠٤. محاولة تانية بعد وقفة قصيرة، ولو فشلت
  // بنرمي رسالة واضحة بدل ما نرجّع قايمة فاضية من غير سبب.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await fetch(url, { headers: { apikey: ANON, authorization: `Bearer ${token || ANON}` } });
    if (res.ok) {
      const list = await res.json();
      if (list.length) {
        PRODUCT_CACHE.set(cacheKey, list);
        return list;
      }
      last = { status: res.status, text: 'قايمة فاضية' };
    } else {
      last = { status: res.status, text: (await res.text()).slice(0, 120) };
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`أصناف المحل ${shopId} مجابتش: ${last.status} ${last.text}`);
}

/** نفس placeOrder بس الفشل بيتسجل كطلب فاشل بدل ما يوقّع الجلسة كلها. */
function safePlace(session, shopId, index) {
  return placeOrder(session, shopId, index).catch((error) => ({
    status: 0,
    ms: 0,
    orderId: null,
    error: `استثناء قبل الإرسال: ${String(error.message || error).slice(0, 200)}`,
  }));
}

async function placeOrder(session, shopId, index) {
  // السعر بيتحسب على السيرفر من الصنف نفسه — إحنا بنبعت الصنف والكمية بس.
  const list = await productsFor(shopId, session.token);
  if (!list.length) throw new Error(`مفيش أصناف متاحة في المحل ${shopId}`);
  const pick = list[index % list.length];
  const items = [{ product_id: pick.id, quantity: 1 + (index % 2) }];
  const started = Date.now();
  const res = await fetch(`${URL_BASE}/rest/v1/rpc/place_order`, {
    method: 'POST',
    headers: {
      apikey: ANON,
      authorization: `Bearer ${session.token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      p_shop_ids: [shopId],
      p_items: items,
      p_address_text: 'المرج الجديدة، القاهرة',
      p_lat: 30.1904,
      p_lng: 31.3523,
      p_notes: 'اختبار حمل',
      p_payment_mode: 'cash',
      p_client_token: `load-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    }),
  });
  const ms = Date.now() - started;
  const text = await res.text();
  let orderId = null;
  let error = null;
  try {
    const parsed = JSON.parse(text);
    orderId = typeof parsed === 'string' ? parsed : parsed?.id ?? parsed?.order_id ?? null;
    if (!orderId && !res.ok) error = text.slice(0, 300);
    else if (!orderId) error = `رد غير متوقع: ${text.slice(0, 120)}`;
  } catch {
    error = text.slice(0, 300);
  }
  record({ at: new Date().toISOString(), shop: shopId, customer: session.phone, status: res.status, ms, orderId, error });
  return { status: res.status, ms, orderId, error };
}

function summarise(label, results) {
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const ok = results.filter((r) => r.status >= 200 && r.status < 300).length;
  const failed = results.length - ok;
  const codes = {};
  for (const r of results) codes[r.status] = (codes[r.status] || 0) + 1;
  const pick = (q) => times[Math.min(times.length - 1, Math.floor(times.length * q))] ?? 0;
  const reasons = {};
  for (const r of results) {
    if (r.error) reasons[r.error.slice(0, 120)] = (reasons[r.error.slice(0, 120)] || 0) + 1;
  }
  console.log(`\n== ${label}`);
  console.log(`طلبات ${results.length} · نجح ${ok} · فشل ${failed}`);
  console.log(`أكواد الرد: ${JSON.stringify(codes)}`);
  console.log(`الزمن (مللي): أقل ${times[0] ?? 0} · متوسط ${Math.round(times.reduce((a, b) => a + b, 0) / (times.length || 1))} · p95 ${pick(0.95)} · أعلى ${times[times.length - 1] ?? 0}`);
  if (Object.keys(reasons).length) console.log(`أسباب الفشل: ${JSON.stringify(reasons, null, 1)}`);
}


async function rpc(name, body, token) {
  const res = await fetch(`${URL_BASE}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: ANON, authorization: `Bearer ${token || ANON}`, 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const text = await res.text();
  try { return { ok: res.ok, status: res.status, data: JSON.parse(text) }; }
  catch { return { ok: res.ok, status: res.status, data: null, raw: text.slice(0, 200) }; }
}

async function recordRun(payload) {
  const r = await rpc('record_load_test_run', { p: payload });
  if (!r.ok) console.log('تحذير: الصف ما اتسجلش', r.status, r.raw || '');
}

/** جلسة واحدة من الوركفلو: تحمل أساسي أو ذروة، بتسجل نفسها سواء نجحت أو فشلت. */
async function session() {
  try {
    await sessionBody();
  } catch (error) {
    const message = String(error?.message || error).slice(0, 300);
    console.log('الجلسة وقعت:', message);
    await recordRun({ mode: 'aborted', aborted: true, note: message });
    process.exitCode = 1;
  }
}

async function sessionBody() {
  const m = await rpc('load_test_metrics');
  const metrics = m.data || {};
  if ((metrics.db_size_mb ?? 0) > 400) {
    await recordRun({ mode: 'aborted', aborted: true, db_size_mb: metrics.db_size_mb, orders_total: metrics.orders_total, note: 'حجم الداتابيز عدّى ٤٠٠ ميجا — وقفنا قبل ما المشروع يتقفل.' });
    console.log('توقف أمان: حجم الداتابيز', metrics.db_size_mb);
    return;
  }
  const minute = new Date().getUTCMinutes();
  const isPeak = minute % 30 < 3;
  // طلبه بالحرف: ٥٠+ أوردر في نفس اللحظة. الـ٥٠ دول Promise.all واحد، يعني
  // متزامنين فعلًا مش واحد ورا التاني.
  const want = isPeak ? 60 : 50;
  const label = isPeak ? 'peak' : 'base';

  // حارس ضد جلسة مكررة: لو في جلسة اتسجلت في آخر ٨ دقايق (من GitHub أو من
  // المشغّل البديل) بنسيبها هي، عشان ما نضاعفش الحمل على السيرفر.
  const recent = await rpc('load_test_metrics');
  if (recent.ok) {
    const last = await fetch(
      `${URL_BASE}/rest/v1/load_test_runs?select=ran_at,aborted&order=ran_at.desc&limit=1`,
      { headers: { apikey: ANON, authorization: `Bearer ${ANON}` } },
    )
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
    const lastAt = last[0]?.ran_at ? Date.parse(last[0].ran_at) : 0;
    if (!process.env.LOAD_FORCE && lastAt && Date.now() - lastAt < 8 * 60 * 1000) {
      console.log(`في جلسة اتسجلت ${Math.round((Date.now() - lastAt) / 60000)} دقيقة قبل كده — مش بنعمل واحدة تانية.`);
      return;
    }
  }

  const sessions = [];
  for (const phone of CUSTOMERS) {
    // بنوقف عند اللي محتاجينه: محاولة الدخول لكل الـ109 بتضرب rate limit على
    // auth، فالـ20 اللي بينجحوا بيتوهوا وسط 89 محاولة فاشلة في كل جلسة.
    if (sessions.length >= want) break;
    try { sessions.push(await signIn(phone)); } catch {}
  }
  if (!sessions.length) {
    await recordRun({ mode: label, aborted: true, db_size_mb: metrics.db_size_mb, orders_total: metrics.orders_total, note: 'مفيش جلسات دخلت' });
    return;
  }

  // الأصناف بتتجهّز قبل الموجة (واحد ورا التاني) عشان الموجة نفسها تبقى
  // place_order بس، ومحل واحد بيرجع أصناف فاضية ما يوقّعش الجلسة.
  for (const shop of [...new Set(SHOP_IDS)]) {
    try {
      await productsFor(shop, sessions[0].token);
    } catch (error) {
      console.log(`تحذير: ${error.message}`);
    }
  }

  // الأوردرات المفتوحة من الجلسات اللي فاتت بتتقفل الأول. من غير كده بعد
  // جلسة أو اتنين كل عميل عنده أوردر مفتوح، وكل الردود تبقى
  // ORDER_ALREADY_PLACED — أرقام حواجز مش حمل.
  // أي حساب مش عميل بيتشال قبل الموجة، مش بعد ما يحرق طلب.
  const customersOnly = sessions.filter((x) => x.role === 'customer');
  if (customersOnly.length !== sessions.length) {
    console.log(`اتشال ${sessions.length - customersOnly.length} حساب مش عميل من القايمة (${sessions.filter((x) => x.role !== 'customer').map((x) => x.phone).join(', ')})`);
  }
  if (customersOnly.length === 0) throw new Error('مفيش ولا حساب عميل صالح في القايمة');
  const count = Math.min(want, customersOnly.length);
  if (count < want) console.log(`عملاء صالحين ${customersOnly.length} بس — الجلسة هتبقى ${count} مش ${want}.`);
  sessions.length = 0;
  sessions.push(...customersOnly);

  const recycle = await rpc('load_test_recycle', { p_limit: 500 }, sessions[0].token);
  if (!recycle.ok) console.log('تحذير: تنضيف الأوردرات القديمة ما اشتغلش', recycle.status, recycle.raw || '');
  else console.log(`اتقفل ${recycle.data} أوردر مفتوح من جلسات فاتت`);

  // دوران على العملاء: كل عميل مرة واحدة في الدفعة، فحارس «أوردر كل ٥ ثواني» مش بيشتغل.
  const started = Date.now();
  const results = await Promise.all(
    Array.from({ length: count }, (_, i) => {
      const shop = SHOP_IDS[i % SHOP_IDS.length];
      return safePlace(sessions[i % sessions.length], shop, started + i);
    }),
  );
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const ok = results.filter((r) => r.status >= 200 && r.status < 300).length;
  const kinds = {};
  for (const r of results) {
    if (!r.error) continue;
    let key = r.error;
    try { key = JSON.parse(r.error).message || r.error; } catch {}
    kinds[key] = (kinds[key] || 0) + 1;
  }
  const pick = (q) => times[Math.min(times.length - 1, Math.floor(times.length * q))] ?? null;
  await recordRun({
    mode: label,
    requests: results.length,
    ok,
    failed: results.length - ok,
    min_ms: times[0] ?? null,
    avg_ms: Math.round(times.reduce((a, b) => a + b, 0) / (times.length || 1)),
    p95_ms: pick(0.95),
    max_ms: times[times.length - 1] ?? null,
    error_kinds: kinds,
    db_size_mb: metrics.db_size_mb,
    orders_total: metrics.orders_total,
  });
  summarise(`${label} · ${count} متزامن`, results);

  // التنضيف بعد الجلسة كمان، مش قبلها بس: الجلسة نفسها بتسيب أوردرات مفتوحة،
  // ولو مااتقفلوش كل جلسة بتاكل خانة من الخمسين اللي بعدها.
  const cleanup = await rpc('load_test_recycle', { p_limit: 500 }, sessions[0].token);
  if (!cleanup.ok) console.log('تحذير: تنضيف بعد الجلسة ما اشتغلش', cleanup.status, cleanup.raw || '');
  else console.log(`اتقفل ${cleanup.data} أوردر بعد الجلسة`);
  const after = await rpc('load_test_metrics');
  console.log('أوردرات حمل مفتوحة بعد التنضيف:', after.data?.open_load_orders ?? '—');
}

async function main() {
  const mode = process.argv[2] || 'wave1';
  if (mode === 'session') return session();
  if (!CUSTOMERS.length) throw new Error('محتاج LOAD_CUSTOMERS (أرقام مفصولة بفاصلة)');
  if (!SHOP_IDS.length) throw new Error('محتاج LOAD_SHOPS (uuid مفصولة بفاصلة)');

  console.log(`دخول ${CUSTOMERS.length} عميل…`);
  const sessions = [];
  for (const phone of CUSTOMERS) {
    try {
      sessions.push(await signIn(phone));
    } catch (error) {
      console.log(`تخطي ${phone}: ${error.message}`);
    }
  }
  console.log(`دخل ${sessions.length} من ${CUSTOMERS.length}`);

  const wave = (shopId, count) =>
    Promise.all(
      Array.from({ length: count }, (_, i) => safePlace(sessions[i % sessions.length], shopId, i)),
    );

  if (mode === 'smoke') {
    summarise('أوردر واحد للتأكد إن المسار شغال', await wave(SHOP_IDS[0], 1));
  } else if (mode === 'wave1') {
    summarise('٥٠ أوردر في نفس اللحظة على محل واحد', await wave(SHOP_IDS[0], 50));
  } else if (mode === 'wave2') {
    const jobs = [];
    for (const shopId of SHOP_IDS.slice(0, 5)) {
      for (let i = 0; i < 10; i += 1) {
        jobs.push(safePlace(sessions[(jobs.length + i) % sessions.length], shopId, jobs.length));
      }
    }
    summarise('٥ محلات × ١٠ أوردر في نفس اللحظة', await Promise.all(jobs));
  } else if (mode === 'repeat') {
    summarise('نفس الـ٥٠ تاني على نفس المحل', await wave(SHOP_IDS[0], 50));
  } else {
    throw new Error(`وضع مش معروف: ${mode}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
