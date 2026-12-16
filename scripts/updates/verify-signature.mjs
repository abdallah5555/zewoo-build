// يتأكد إن اللي السيرفر بيرجّعه فعلاً موقّع بالشهادة اللي في الريبو.
// بيطلب المانيفست بنفس طريقة التطبيق اللي بيتحقق من التوقيع
// (expo-expect-signature)، وبيتحقق من التوقيع على البايتات اللي وصلت بالظبط.
//
// الاستخدام:
//   node scripts/updates/verify-signature.mjs --base https://delivery-updates.pages.dev --runtime 0.2.0 --channel preview

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const base = (arg('base', 'https://delivery-updates.pages.dev')).replace(/\/+$/, '');
const runtime = arg('runtime', '0.2.0');
const channel = arg('channel', 'preview');
const keyId = arg('keyid', 'main');

const cs = await import('@expo/code-signing-certificates');
const certificate = cs.convertCertificatePEMToCertificate(await readFile('certs/certificate.pem', 'utf8'));

const res = await fetch(base, {
  headers: {
    accept: 'application/expo+json',
    'expo-channel-name': channel,
    'expo-runtime-version': runtime,
    'expo-platform': 'android',
    'expo-protocol-version': '1',
    'expo-expect-signature': `sig, keyid="${keyId}", alg="rsa-v1_5-sha256"`,
  },
});

const body = Buffer.from(await res.arrayBuffer());
const header = res.headers.get('expo-signature');
const problems = [];

if (res.status !== 200) problems.push(`status ${res.status} مش 200`);
if (!header) problems.push('مفيش هيدر expo-signature');

let sigOk = false;
if (header) {
  const m = /sig="([^"]+)"/.exec(header);
  const kid = /keyid="([^"]*)"/.exec(header)?.[1] ?? null;
  const alg = /alg="([^"]*)"/.exec(header)?.[1] ?? null;
  if (!m) problems.push('التوقيع في الهيدر مش بصيغة sig="..."');
  if (kid && kid !== keyId) problems.push(`keyid في الهيدر ${kid} مش ${keyId}`);
  if (alg && alg !== 'rsa-v1_5-sha256') problems.push(`alg في الهيدر ${alg}`);
  if (m) {
    const sig = Buffer.from(m[1], 'base64');
    const digest = createHash('sha256').update(body).digest().toString('binary');
    sigOk = certificate.publicKey.verify(digest, sig.toString('binary'));
    if (!sigOk) problems.push('التوقيع مش بيتحقق على البايتات اللي وصلت');
  }
}

// نفس الفحص على بايت متغيّر: لازم يفشل. لو نجح، يبقى إحنا مش بنتحقق من حاجة.
let tamperedRejected = false;
if (header) {
  const m = /sig="([^"]+)"/.exec(header);
  if (m) {
    const sig = Buffer.from(m[1], 'base64');
    const flipped = Buffer.from(body);
    flipped[0] = flipped[0] ^ 1;
    const digest = createHash('sha256').update(flipped).digest().toString('binary');
    tamperedRejected = !certificate.publicKey.verify(digest, sig.toString('binary'));
    if (!tamperedRejected) problems.push('توقيع على بايت متغيّر عدّى، الفحص مش شغال');
  }
}

console.log(JSON.stringify({
  base, channel, runtime,
  status: res.status,
  bodyBytes: body.length,
  hasSignatureHeader: Boolean(header),
  signatureVerifies: sigOk,
  tamperedRejected,
  problems,
  ok: problems.length === 0,
}, null, 2));
process.exit(problems.length === 0 ? 0 : 1);
