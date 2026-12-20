// يتأكد إن المفتاح اللي بنوقّع بيه هو نفسه بتاع الشهادة اللي بتتحقن في التطبيق.
// لو الاتنين مش متطابقين، التطبيق بيرفض كل تحديث، والأعراض بتبان زي "التحديث
// مش بيوصل" من غير أي رسالة.
//
// الاستخدام:
//   node scripts/updates/check-key.mjs --key /tmp/delivery-keys/private-key.pem
//   node scripts/updates/check-key.mjs --pass-file /tmp/pass.txt   (يفك المشفّر الأول)

import { createDecipheriv, createHash, scryptSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const cs = await import('@expo/code-signing-certificates');

let privateKeyPEM = null;
const keyPath = arg('key');
const passFile = arg('pass-file');
if (keyPath) {
  privateKeyPEM = await readFile(keyPath, 'utf8');
} else if (passFile) {
  const sealed = JSON.parse(await readFile('certs/private-key.pem.enc', 'utf8'));
  const pass = (await readFile(passFile, 'utf8')).trim();
  const derived = scryptSync(pass, Buffer.from(sealed.salt, 'base64'), 32);
  const d = createDecipheriv('aes-256-gcm', derived, Buffer.from(sealed.iv, 'base64'));
  d.setAuthTag(Buffer.from(sealed.tag, 'base64'));
  privateKeyPEM = Buffer.concat([d.update(Buffer.from(sealed.data, 'base64')), d.final()]).toString('utf8');
} else {
  console.error('لازم --key أو --pass-file');
  process.exit(1);
}

const privateKey = cs.convertPrivateKeyPEMToPrivateKey(privateKeyPEM);
const publicKey = cs.convertPublicKeyPEMToPublicKey(await readFile('certs/public-key.pem', 'utf8'));
const certificate = cs.convertCertificatePEMToCertificate(await readFile('certs/certificate.pem', 'utf8'));

// المطابقة اللي بتفرق فعلاً: المفتاح العام اللي جوه الشهادة لازم يكون هو نفسه
// المفتاح العام بتاع المفتاح الخاص اللي بنوقّع بيه. التطبيق بيتحقق من توقيع
// المانيفست بالمفتاح العام اللي في الشهادة المدمجة، فده بالظبط الشرط.
// validateSelfSignedCertificate بتاعة @expo أضيق من كده (بترفض شهادات
// self-signed سليمة معمولة بـopenssl)، فبنسجل نتيجتها للمعلومة بس.
import { createPrivateKey, X509Certificate } from 'node:crypto';
let matches = false;
let certSubject = null;
let certValidTo = null;
try {
  const pk = createPrivateKey(privateKeyPEM);
  const cert = new X509Certificate(await readFile('certs/certificate.pem', 'utf8'));
  certSubject = cert.subject.replace(/\n/g, ', ');
  certValidTo = cert.validTo;
  matches = cert.checkPrivateKey(pk) === true;
} catch (e) {
  matches = false;
}
let selfSignedCheck = null;
try {
  selfSignedCheck = cs.validateSelfSignedCertificate(certificate, { privateKey, publicKey }) !== false;
} catch (e) {
  selfSignedCheck = String(e && e.message ? e.message : e).slice(0, 80);
}

const modulusFingerprint = createHash('sha256')
  .update(Buffer.from(certificate.publicKey.n.toString(16), 'hex'))
  .digest('hex');

console.log(JSON.stringify({
  keyMatchesCertificate: matches,
  selfSignedCheck,
  certSubject,
  certValidTo,
  validTo: certificate.validity?.notAfter?.toISOString?.() ?? null,
  modulusSha256: modulusFingerprint,
}, null, 2));
process.exit(matches ? 0 : 2);
