// فك تشفير مفتاح توقيع التحديثات لمكان مؤقت عشان scripts/updates/publish.mjs يستخدمه.
//
// المفتاح نفسه مش في الريبو. اللي في الريبو نسخة مشفّرة (certs/private-key.pem.enc)،
// وكلمة السر بتاعت فك التشفير محفوظة في الخزنة (vault) باسم
// "Expo OTA code signing key (delivery)".
//
// الاستخدام:
//   node scripts/updates/unseal-key.mjs --pass-file /tmp/pass.txt --out /tmp/delivery-keys/private-key.pem
//
// بعد النشر امسح الملف المؤقت.

import { createDecipheriv, scryptSync } from 'node:crypto';
import { readFile, writeFile, mkdir, chmod } from 'node:fs/promises';
import path from 'node:path';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const passFile = arg('pass-file');
const out = arg('out', '/tmp/delivery-keys/private-key.pem');
const sealedPath = arg('sealed', 'certs/private-key.pem.enc');

if (!passFile) {
  console.error('لازم --pass-file (ملف فيه كلمة سر فك التشفير من الخزنة)');
  process.exit(1);
}

const sealed = JSON.parse(await readFile(sealedPath, 'utf8'));
const pass = (await readFile(passFile, 'utf8')).trim();
const salt = Buffer.from(sealed.salt, 'base64');
const iv = Buffer.from(sealed.iv, 'base64');
const tag = Buffer.from(sealed.tag, 'base64');
const data = Buffer.from(sealed.data, 'base64');

const derived = scryptSync(pass, salt, 32);
const d = createDecipheriv('aes-256-gcm', derived, iv);
d.setAuthTag(tag);
const key = Buffer.concat([d.update(data), d.final()]);

await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, key, { mode: 0o600 });
await chmod(out, 0o600);
console.log(JSON.stringify({ unsealed: out, bytes: key.length }));

// المفتاح اتغيّر لـv2 (20 ديسمبر 2026): الباسفريز القديمة ضاعت، والملف المشفّر
// الجديد بصمته 8bfe4b47… والشهادة d135a72f…، والاتنين بقوا في أسرار الريبو.
