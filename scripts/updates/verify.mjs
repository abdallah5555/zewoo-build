// بنكلّم سيرفر التحديثات بنفس شكل التطبيق بالظبط، ونتأكد إن اللي راجع منه
// صالح فعلاً: نفس الهيدرز اللي expo-updates بيبعتها، والملفات اللي المانيفست
// بيشاور عليها بنفس الهاش. لو الهاش مش مطابق، التطبيق بيرفض التحديث ويفضل
// على النسخة القديمة، فالتشييك ده هو اللي بيمنع تحديث ميت.
//
//   node scripts/updates/verify.mjs --base https://delivery-updates.pages.dev --runtime 0.1.0 --channel preview

import { createHash } from 'node:crypto';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const base = (arg('base', 'https://delivery-updates.pages.dev')).replace(/\/+$/, '');
const runtime = arg('runtime', '0.1.0');
const channel = arg('channel', 'preview');
const platform = arg('platform', 'android');

const problems = [];
const ok = (label, extra = '') => console.log(`PASS ${label}${extra ? ' — ' + extra : ''}`);
const bad = (label, extra = '') => { problems.push(label); console.log(`FAIL ${label}${extra ? ' — ' + extra : ''}`); };

const started = Date.now();
const res = await fetch(base, {
  headers: {
    accept: 'multipart/mixed,application/expo+json,application/json',
    'expo-platform': platform,
    'expo-protocol-version': '1',
    'expo-runtime-version': runtime,
    'expo-channel-name': channel,
    'expo-api-version': '1',
    'user-agent': 'expo-updates/verify',
  },
});
const ms = Date.now() - started;

if (res.status !== 200) {
  bad('status', `${res.status} (expected 200)`);
  console.log(JSON.stringify({ base, runtime, channel, problems }, null, 2));
  process.exit(1);
}
ok('status 200', `${ms}ms`);

const type = res.headers.get('content-type') ?? '';
type.includes('expo+json') ? ok('content-type', type) : bad('content-type', type);
res.headers.get('expo-sfv-version') === '0' ? ok('expo-sfv-version header', '0') : bad('expo-sfv-version header missing');
res.headers.get('expo-protocol-version')
  ? ok('expo-protocol-version header', res.headers.get('expo-protocol-version'))
  : bad('expo-protocol-version header missing');

const manifest = await res.json();
manifest.id ? ok('manifest id', manifest.id) : bad('manifest id missing');
manifest.runtimeVersion === runtime
  ? ok('runtimeVersion matches', runtime)
  : bad('runtimeVersion mismatch', `${manifest.runtimeVersion} != ${runtime}`);
manifest.createdAt ? ok('createdAt', manifest.createdAt) : bad('createdAt missing');

async function checkFile(label, item) {
  if (!item?.url || !item?.hash) return bad(`${label} entry incomplete`);
  const r = await fetch(item.url);
  if (!r.ok) return bad(`${label} download`, `${r.status} ${item.url}`);
  const bytes = Buffer.from(await r.arrayBuffer());
  const hash = createHash('sha256').update(bytes).digest('base64url');
  hash === item.hash
    ? ok(`${label} hash`, `${bytes.length} bytes`)
    : bad(`${label} hash mismatch`, `${item.url}`);
  // نوع المحتوى مش شرط عند expo-updates: بيتحقق من الهاش بس. بنطبعه للمعلومة
  // من غير ما نعدّه فشل، لأن Cloudflare بيحط نوعه هو لبعض الملفات.
  if (item.contentType && !(r.headers.get('content-type') ?? '').includes(item.contentType.split(';')[0])) {
    console.log(`note ${label} content-type — ${r.headers.get('content-type')} != ${item.contentType} (hash is what the app checks)`);
  }
}

manifest.extra?.expoClient?.extra?.eas?.projectId ? ok('extra.expoClient carries projectId') : bad('extra.expoClient missing');
await checkFile('bundle', manifest.launchAsset);
// كل الأصول مش عيّنة: الموبايل بينزّلهم كلهم، ولو واحد هاشه غلط التحديث بيتلغى كله.
for (const [i, asset] of (manifest.assets ?? []).entries()) await checkFile(`asset ${i + 1}/${manifest.assets.length}`, asset);
console.log(`assets in manifest: ${manifest.assets?.length ?? 0}`);

const wrongRuntime = await fetch(base, {
  headers: { 'expo-platform': platform, 'expo-protocol-version': '1', 'expo-runtime-version': '9.9.9', 'expo-channel-name': channel },
});
wrongRuntime.status === 204
  ? ok('unknown runtime gets 204', 'app keeps its own copy')
  : bad('unknown runtime', `expected 204, got ${wrongRuntime.status}`);

console.log(JSON.stringify({ base, channel, runtime, problems, ok: problems.length === 0 }, null, 2));
process.exit(problems.length === 0 ? 0 : 1);

// diag run: تشغيل تشخيصي لبصمات مفتاح التوقيع (هيتشال بعد ما نعرف السبب).

// diag run 2

// run: signed publish with the passphrase passed as env

// run: capture which sub-step fails

// run: signed publish with the corrected self-signed certificate

// run: check the public-key match, not self-signed strictness

// run: cert.checkPrivateKey based match
