// نشر تحديث زيو دليفري على سيرفرنا (Cloudflare Pages) بدل سيرفر إكسبو.
//
// الخطوات:
//   npx expo export --platform android --output-dir /tmp/exp-android
//   node scripts/updates/publish.mjs --export /tmp/exp-android --channel preview --runtime 0.1.0
//   cd updates-site && npx wrangler pages deploy public --project-name delivery-updates --branch main
//
// مهم: التنزيل لازم يتعمل من جوّه updates-site. لو اتعمل من جذر الريبو
// (wrangler pages deploy updates-site/public) الدالة اللي بترد على التطبيق
// مش بتترفع، والجذر بيرجع 404 والتحديث ما بيوصلش أبداً. scripts/updates/verify.mjs
// بيمسك الحالة دي.
//
// المانيفست بيتكتب في manifests/<channel>/<runtime>.json، ونسخة تاريخية في
// updates/<id>.json عشان الرجوع لنسخة قديمة يبقى تبديل ملف واحد.
//
// الهاش هنا base64url لـ sha256 لبايتات الملف زي ما expo-updates بيتوقعها،
// وبنحسبه من الملفات نفسها مش من أي حاجة مكتوبة.

import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const exportDir = arg('export');
const channel = arg('channel', 'preview');
// النسخة الافتراضية هي runtimeVersion اللي في app.json، عشان ما ننشرش بالغلط
// لنسخة تشغيل قديمة والتطبيق الجديد ما يشوفش التحديث.
const appJson = JSON.parse(await readFile(new URL('../../app.json', import.meta.url), 'utf8'));
const runtime = arg('runtime', appJson?.expo?.runtimeVersion ?? '0.1.0');
const base = (arg('base', 'https://delivery-updates.pages.dev')).replace(/\/+$/, '');
const outDir = arg('out', 'updates-site/public');
const platform = arg('platform', 'android');
// مفتاح التوقيع. مش في الريبو: بيتقرا من برة، ولو مش موجود بننشر من غير توقيع
// وب نقولها بصوت عالي بدل ما نسيب التطبيق يرفض تحديث من غير ما نعرف.
const keyPath = arg('key', process.env.EXPO_UPDATE_PRIVATE_KEY_PATH || null);
const certPath = arg('cert', 'certs/certificate.pem');
const keyId = arg('keyid', 'main');
const KEY_ALG = 'rsa-v1_5-sha256';

if (!exportDir) {
  console.error('لازم --export <المجلد اللي طلع من expo export>');
  process.exit(1);
}

// ── البوابة ────────────────────────────────────────────────────────────────
// مفيش حزمة تتنشر لنسخة تشغيل غير اللي الـAPK اللي اتنشر فعلاً بيقبلها، ومفيش
// حزمة تتنشر لنسخة مقفولة في دالة الموقع.
//
// السبب: ٢٠٢٦-١٢-١٥ الساعة ٠٥:٠٦ حزمة اتنشرت لـ0.4.3 من كوميت ما حدش شغّله،
// وكانت هتوصل تليفون مع أول APK يفتح. السجل اللي بنقارن بيه هو
// updates-site/shipped-apk.json، وبيتكتب بإيد لما APK يتنشر: النسخة، رقمها،
// وهاش الملف. مفيش سجل = مفيش نشر.
const shippedPath = new URL('../../updates-site/shipped-apk.json', import.meta.url);

async function refuse(reason, detail) {
  console.error(`مفيش نشر: ${reason}`);
  if (detail) console.error(detail);
  process.exit(1);
}

// مصدر الحقيقة لنسخة الـAPK اللي اتنشر: أصل apk-runtime.json اللي بناء الـAPK
// نفسه بينشره جوه الـrelease. الملف المكتوب بإيد (shipped-apk.json) بقى احتياطي
// بس — لأنه فضل على 0.4.3 في صمت وكل نشر OTA كان بيترفض من غير ما حد ياخد باله.
const shippedRuntimeArg = arg('shipped-runtime', null);
let shipped = null;
if (shippedRuntimeArg) {
  shipped = { runtimeVersion: shippedRuntimeArg, source: arg('shipped-source', 'release asset apk-runtime.json') };
  console.log(`سجل الـAPK: ${shipped.source} · runtimeVersion ${shipped.runtimeVersion}`);
} else {
  try {
    shipped = JSON.parse(await readFile(shippedPath, 'utf8'));
  } catch (err) {
    await refuse('مفيش سجل للـAPK اللي اتنشر (updates-site/shipped-apk.json)', String(err?.message ?? err));
  }
}
if (!shipped?.runtimeVersion) {
  await refuse('سجل الـAPK اللي اتنشر مفيهوش runtimeVersion');
}
if (runtime !== shipped.runtimeVersion) {
  await refuse(
    `الحزمة runtimeVersion ${runtime}، والـAPK اللي اتنشر runtimeVersion ${shipped.runtimeVersion}`,
    'الحزمة دي إما مش هتوصل التليفون أصلاً، أو هتوصل لنسخة مش بتاعته. اكتب نسخة الـAPK اللي اتنشر في updates-site/shipped-apk.json الأول.',
  );
}

// النسخ المقفولة في الدالة: النشر ليها محتاج رفع القفلة في كوميت لوحده الأول،
// عشان القرار يبان في التاريخ بدل ما يعدي مع نشرة.
const fnSource = await readFile(new URL('../../updates-site/functions/index.js', import.meta.url), 'utf8');
const blockedMatch = fnSource.match(/BLOCKED_RUNTIMES\s*=\s*new Set\(\[([^\]]*)\]\)/);
if (!blockedMatch) {
  await refuse(
    'مش لاقي BLOCKED_RUNTIMES في updates-site/functions/index.js',
    'البوابة بتقارن بالقايمة اللي في الدالة، ولو مش قادرة تقراها مش بتنشر.',
  );
}
const blocked = [...blockedMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
if (blocked.includes(runtime)) {
  await refuse(
    `runtimeVersion ${runtime} مقفول في updates-site/functions/index.js`,
    `التطبيق اللي نسخته ${runtime} مش مسموح له ياخد تحديث دلوقتي. شيل ${runtime} من BLOCKED_RUNTIMES في كوميت لوحده، وبعدها انشر.`,
  );
}

const meta = JSON.parse(await readFile(path.join(exportDir, 'metadata.json'), 'utf8'));
const files = meta?.fileMetadata?.[platform];
if (!files?.bundle) {
  console.error(`مفيش bundle لـ ${platform} في metadata.json`);
  process.exit(1);
}

const CONTENT_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
  mp4: 'video/mp4', mp3: 'audio/mpeg', json: 'application/json', hbc: 'application/javascript',
  js: 'application/javascript',
};

async function publishFile(relPath, ext, bucket) {
  const bytes = await readFile(path.join(exportDir, relPath));
  const hashHex = createHash('sha256').update(bytes).digest('hex');
  // base64url بدون = (RFC 4648)، مش base64 العادي. expo-updates بيقارن النص ده حرف بحرف،
  // واللي فيه + و / و = بيتعتبر هاش غلط والتحديث كله بيتلغى من غير أي رسالة.
  const hashB64 = createHash('sha256').update(bytes).digest('base64url');
  const name = ext ? `${hashHex}.${ext}` : hashHex;
  const dir = path.join(outDir, bucket);
  await mkdir(dir, { recursive: true });
  await copyFile(path.join(exportDir, relPath), path.join(dir, name));
  return {
    key: hashHex,
    url: `${base}/${bucket}/${name}`,
    contentType: CONTENT_TYPES[ext] ?? 'application/octet-stream',
    hash: hashB64,
    fileExtension: ext ? `.${ext}` : undefined,
    _bytes: bytes.length,
  };
}

const launchAssetFull = await publishFile(files.bundle, 'hbc', 'bundle');
// الأصل الرئيسي: الامتداد بيتتجاهل ومتوصى يتشال.
const { fileExtension: _ignored, ...launchAsset } = launchAssetFull;
const assets = [];
for (const asset of files.assets ?? []) {
  assets.push(await publishFile(asset.path, asset.ext ?? path.extname(asset.path).replace('.', ''), 'assets'));
}

const expoClientConfig = JSON.parse(execFileSync('npx', ['expo', 'config', '--type', 'public', '--json'], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }));
const id = randomUUID();
const createdAt = new Date().toISOString();
const strip = ({ _bytes, ...rest }) => rest;
const manifest = {
  id,
  createdAt,
  runtimeVersion: runtime,
  launchAsset: strip(launchAsset),
  assets: assets.map(strip),
  metadata: {},
  // expo-constants بيقرا إعدادات التطبيق (مثلاً projectId بتاع الإشعارات) من هنا بعد التحديث.
  extra: { expoClient: expoClientConfig },
};

const manifestDir = path.join(outDir, 'manifests', channel);
await mkdir(manifestDir, { recursive: true });
await mkdir(path.join(outDir, 'updates'), { recursive: true });
// نفس البايتات اللي بتتكتب هي اللي بتتوقّع، عشان التطبيق بيتحقق من البايتات
// اللي جاله بالظبط. أي فرق ولو مسافة واحدة بيخلي التحديث مرفوض.
const manifestBody = JSON.stringify(manifest);
await writeFile(path.join(manifestDir, `${runtime}.json`), manifestBody);
await writeFile(path.join(outDir, 'updates', `${id}.json`), manifestBody);

// التطبيق بيبعت اسم القناة اللي في إعداده، وإحنا مش عارفينه وقت البناء. لو بعت
// «production» والدالة مالقيتش ملف بالقناة دي، بترجع فاضي والتحديث ما بيوصلش
// من غير أي رسالة. فالمانيفست بيتكتب على القناتين **بنفس البايتات ونفس الـid**.
const CHANNEL_ALIASES = ['preview', 'production'];
for (const alias of CHANNEL_ALIASES) {
  if (alias === channel) continue;
  const dir = path.join(outDir, 'manifests', alias);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${runtime}.json`), manifestBody);
}

// توقيع المانيفست بالمفتاح الخاص. الهيدر اللي السيرفر بيرجّعه اسمه expo-signature
// وبيكون بالشكل: sig="<base64>", keyid="main", alg="rsa-v1_5-sha256"
let signatureHeader = null;
if (keyPath) {
  const require = createRequire(import.meta.url);
  const cs = require('@expo/code-signing-certificates');
  const fs = await import('node:fs/promises');
  const privateKeyPEM = await fs.readFile(keyPath, 'utf8');
  const certificatePEM = await fs.readFile(certPath, 'utf8');
  const privateKey = cs.convertPrivateKeyPEMToPrivateKey(privateKeyPEM);
  const certificate = cs.convertCertificatePEMToCertificate(certificatePEM);
  const sig = cs.signBufferRSASHA256AndVerify(privateKey, certificate, Buffer.from(manifestBody, 'utf8'));
  signatureHeader = `sig="${sig}", keyid="${keyId}", alg="${KEY_ALG}"`;
  await writeFile(path.join(manifestDir, `${runtime}.sig`), signatureHeader);
  await writeFile(path.join(outDir, 'updates', `${id}.sig`), signatureHeader);
  for (const alias of CHANNEL_ALIASES) {
    if (alias === channel) continue;
    const dir = path.join(outDir, 'manifests', alias);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${runtime}.sig`), signatureHeader);
  }
} else {
  // نشر من غير مفتاح: لازم نشيل أي توقيع قديم، وإلا السيرفر هيبعت توقيع
  // مش بتاع المانيفست الجديد والتطبيق هيرفض التحديث من غير ما حد يفهم ليه.
  const { rm } = await import('node:fs/promises');
  await rm(path.join(manifestDir, `${runtime}.sig`), { force: true });
  for (const alias of CHANNEL_ALIASES) {
    if (alias === channel) continue;
    await rm(path.join(outDir, 'manifests', alias, `${runtime}.sig`), { force: true });
  }
}

const historyPath = path.join(manifestDir, `${runtime}.history.json`);
let history = [];
try {
  history = JSON.parse(await readFile(historyPath, 'utf8'));
} catch (_) {
  history = [];
}
history.unshift({ id, createdAt, channel, runtime, files: files.assets?.length ?? 0 });
await writeFile(historyPath, JSON.stringify(history.slice(0, 50), null, 2));

console.log(JSON.stringify({
  published: id,
  channel,
  runtime,
  bundle: launchAsset.url,
  bundleBytes: launchAsset._bytes,
  assets: assets.length,
  manifest: `${base}/manifests/${channel}/${runtime}.json`,
  signed: Boolean(signatureHeader),
  previous: history[1]?.id ?? null,
}, null, 2));
