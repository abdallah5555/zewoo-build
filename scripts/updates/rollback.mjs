// الرجوع لنسخة قديمة من غير ما نعمل تحديث جديد: بنبدّل المانيفست الحالي
// بمانيفست نسخة سابقة. التطبيق بيسأل زي العادي وبياخد النسخة القديمة،
// وبالتالي بيرجع عليها في أول فتحة.
//
//   node scripts/updates/rollback.mjs --channel preview --runtime 0.1.0            (يرجع للي قبل الأخير)
//   node scripts/updates/rollback.mjs --channel preview --runtime 0.1.0 --to <id>  (يرجع لنسخة معينة)

import { copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const channel = arg('channel', 'preview');
const runtime = arg('runtime', '0.1.0');
const outDir = arg('out', 'updates-site/public');
const target = arg('to');

const historyPath = path.join(outDir, 'manifests', channel, `${runtime}.history.json`);
const currentPath = path.join(outDir, 'manifests', channel, `${runtime}.json`);

const history = JSON.parse(await readFile(historyPath, 'utf8'));
if (history.length < 2 && !target) {
  console.error('مفيش نسخة أقدم ترجع لها');
  process.exit(1);
}

const wanted = target ?? history[1].id;
const sourcePath = path.join(outDir, 'updates', `${wanted}.json`);
await copyFile(sourcePath, currentPath);

const restored = JSON.parse(await readFile(currentPath, 'utf8'));
await writeFile(historyPath, JSON.stringify(
  [{ id: restored.id, createdAt: restored.createdAt, channel, runtime, restored: true }, ...history.filter((h) => h.id !== restored.id)].slice(0, 50),
  null,
  2,
));

console.log(JSON.stringify({ now: restored.id, createdAt: restored.createdAt, channel, runtime }, null, 2));
