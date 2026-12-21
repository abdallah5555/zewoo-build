/**
 * إعدادات البناء — بتضيف شهادة توقيع التحديثات وقت البناء بس.
 *
 * السبب: التطبيق كان بيقبل أي مانيفست مش موقّع، لأن `codeSigningCertificate`
 * مكانش موجود في `app.json` خالص. الشهادة عامة بطبيعتها (بتبقى جوه الـAPK)،
 * بس مش في الشجرة — بتيجي من سر وقت البناء أو من `certs/certificate.pem`
 * اللي الوركفلو بيفكّه من السر قبل `expo prebuild`.
 *
 * لو مفيش شهادة (بناء ويب مثلاً)، الإعداد بيرجع زي ما هو من غير تغيير.
 */
const { existsSync, readFileSync } = require('fs');
const { join } = require('path');

function readCertificate() {
  const b64 = process.env.CERTIFICATE_PEM_B64;
  if (b64 && b64.trim().length > 0) {
    const decoded = Buffer.from(b64, 'base64').toString('utf8').trim();
    if (decoded.includes('BEGIN CERTIFICATE')) return decoded;
  }
  const onDisk = join(__dirname, 'certs', 'certificate.pem');
  if (existsSync(onDisk)) {
    const pem = readFileSync(onDisk, 'utf8').trim();
    if (pem.includes('BEGIN CERTIFICATE')) return pem;
  }
  return null;
}

module.exports = ({ config }) => {
  const certificate = readCertificate();
  if (!certificate) return config;

  return {
    ...config,
    updates: {
      ...config.updates,
      codeSigningCertificate: certificate,
      // نفس الـkeyid اللي `scripts/updates/publish.mjs` بيوقّع بيه.
      codeSigningMetadata: { alg: 'rsa-v1_5-sha256', keyid: 'main' },
    },
  };
};
