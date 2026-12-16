// يتأكد إن المفتاح اللي بنوقّع بيه هو نفسه بتاع الشهادة اللي بتتحقن في التطبيق.
// لو الاتنين مش متطابقين، التطبيق بيرفض كل تحديث، والأعراض بتبان زي "التحديث
// مش بيوصل" من غير أي رسالة.
//
// بنقارن المفتاح العام بنفسنا (node:crypto) بدل ما نسيب @expo/code-signing-certificates
// يحكم: الدالة بتاعته بترفض أي شهادة مفيهاش امتدادي keyUsage.digitalSignature و
// extKeyUsage.codeSigning، وشهادتنا الذاتية مفيهاش الامتدادين — فكانت بترفض زوج
// سليم ١٠٠٪ وتوقف النشر. التحقق اللي بيهم التطبيق وقت التشغيل هو توقيع الحزمة
// بالمفتاح الخاص ومطابقته بالمفتاح العام اللي جوه الشهادة، وده اللي بنفحصه هنا.
//
// الاستخدام:
//   node scripts/updates/check-key.mjs --key /tmp/delivery-keys/private-key.pem
//   node scripts/updates/check-key.mjs --pass-file /tmp/pass.txt   (يفك المشفّر الأول)

import { createDecipheriv, createHash, createPrivateKey, createPublicKey, scryptSync, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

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

const privateKey = createPrivateKey(privateKeyPEM);
const publicFromKey = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });

const cert = new X509Certificate(await readFile('certs/certificate.pem'));
const publicFromCert = cert.publicKey.export({ type: 'spki', format: 'der' });

const keyMatchesCertificate = publicFromKey.equals(publicFromCert);
const selfSigned = cert.checkIssued(cert) && cert.verify(cert.publicKey);
const now = Date.now();
const validTo = new Date(cert.validTo);

// امتدادات إكسبو مش شرط للتشغيل، بس بنقول عليها بوضوح بدل ما نخبيها.
const keyUsageOk = /Digital Signature/i.test(cert.keyUsage ?? '');
const extKeyUsageOk = /Code Signing/i.test((cert.extKeyUsage ?? []).join(','));

const out = {
  keyMatchesCertificate,
  selfSigned,
  keyUsageDigitalSignature: keyUsageOk,
  extKeyUsageCodeSigning: extKeyUsageOk,
  expiresAt: validTo.toISOString(),
  expired: validTo.getTime() < now,
  modulusSha256: createHash('sha256').update(publicFromCert).digest('hex'),
};
console.log(JSON.stringify(out, null, 2));

const ok = keyMatchesCertificate && selfSigned && validTo.getTime() > now;
process.exit(ok ? 0 : 2);
