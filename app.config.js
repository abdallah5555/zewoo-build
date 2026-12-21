/**
 * إعدادات البناء — بتربط شهادة توقيع التحديثات وقت البناء.
 *
 * `updates.codeSigningCertificate` عند Expo **مسار ملف**، مش نص الشهادة نفسه
 * (جرّبناه كنص فالبناء وقع: "File not found at updates.codeSigningCertificate
 * path: -----BEGIN CERTIFICATE-----"). فالملف ده بيضمن إن `certs/certificate.pem`
 * موجود (بيكتبه من CERTIFICATE_PEM_B64 لو لسه مش مكتوب) وبيشاور عليه بالمسار.
 *
 * الشهادة عامة بطبيعتها (بتبقى جوه الـAPK)، ومكانها في الشجرة وقت البناء بس.
 */
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('fs');
const { join } = require('path');

const CERT_PATH = 'certs/certificate.pem';

function ensureCertificate() {
  const abs = join(__dirname, CERT_PATH);
  if (existsSync(abs)) {
    const onDisk = readFileSync(abs, 'utf8');
    if (onDisk.includes('BEGIN CERTIFICATE')) return true;
  }
  const b64 = process.env.CERTIFICATE_PEM_B64;
  if (!b64) return false;
  const decoded = Buffer.from(b64, 'base64').toString('utf8').trim();
  if (!decoded.includes('BEGIN CERTIFICATE')) return false;
  mkdirSync(join(__dirname, 'certs'), { recursive: true });
  writeFileSync(abs, decoded + '\n', { mode: 0o600 });
  return true;
}

module.exports = ({ config }) => {
  if (!ensureCertificate()) return config;

  return {
    ...config,
    updates: {
      ...config.updates,
      // مسار، مش نص — ده اللي Expo بيتوقعه.
      codeSigningCertificate: `./${CERT_PATH}`,
      codeSigningMetadata: { alg: 'rsa-v1_5-sha256', keyid: 'main' },
    },
  };
};
