#!/usr/bin/env node
/**
 * حاجز قبل الدفع: بيمنع دفعة تبني نسخة مش اللي المفروض تتبني.
 *
 * ليه موجود: مرتين في يوم واحد دفعت كوميت وأنا فاكر إن اللي هيتبني نسخة،
 * واللي اتبنى نسخة تانية — لأن الشجرة كانت فيها bump جاهز فوق اللي أنا شايفه.
 * الملف اللي بلمسه مش هو اللي هيتبني؛ اللي هيتبني هو HEAD.
 *
 * بيفحص:
 *   ١) الرقم من `git show HEAD:app.json` (الشجرة اللي هتتبني، مش ملف على الجهاز).
 *   ٢) هل الدفعة دي بتشغّل بناء (بتلمس .ci/build-apk)؟
 *   ٣) آخر إصدار منشور فعلاً على ريبو التحميل.
 *   ٤) لو اتحدد «متوقع» (--expect أو EXPECT_VERSION) — لازم يطابق.
 *
 * الاستخدام:
 *   node scripts/prepush-version-check.mjs
 *   node scripts/prepush-version-check.mjs --expect 0.4.21
 *   EXPECT_VERSION=0.4.21 git push
 */

import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
const expectIndex = args.indexOf('--expect');
const expected = (expectIndex >= 0 ? args[expectIndex + 1] : process.env.EXPECT_VERSION || '').trim() || null;

function run(command) {
  return execSync(command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function parseVersion(value) {
  const hit = String(value || '').match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!hit) return null;
  return [Number(hit[1]), Number(hit[2]), Number(hit[3])];
}

function higher(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

function line(label, value) {
  return `${label}: ${value}`;
}

// ── ١) الشجرة اللي هتتبني ─────────────────────────────────────────────────
let raw;
try {
  raw = run('git show HEAD:app.json');
} catch {
  console.error('✗ مش قادر أقرا app.json من HEAD. اتأكد إنك في الريبو.');
  process.exit(1);
}

let app;
try {
  app = JSON.parse(raw);
} catch {
  console.error('✗ app.json في HEAD مش JSON سليم.');
  process.exit(1);
}

const version = String(app?.expo?.version ?? '').trim();
const versionCode = Number(app?.expo?.android?.versionCode ?? NaN);
const parsed = parseVersion(version);

if (!parsed || !Number.isFinite(versionCode)) {
  console.error(`✗ app.json في HEAD ناقص: version="${version}" versionCode="${versionCode}".`);
  process.exit(1);
}

// ── ٢) هل الدفعة بتشغّل بناء؟ ─────────────────────────────────────────────
let buildTriggered = null;
try {
  const changed = run('git diff --name-only origin/main HEAD').split('\n').map((entry) => entry.trim());
  buildTriggered = changed.includes('.ci/build-apk');
} catch {
  buildTriggered = null;
}

// ── ٣) آخر إصدار منشور ────────────────────────────────────────────────────
function publishedVersions() {
  try {
    const out = run('git ls-remote --tags https://github.com/abdallah5555/zewoo-app');
    return out
      .split('\n')
      .map((entry) => (entry.split('refs/tags/apk-')[1] || '').trim())
      .filter((entry) => parseVersion(entry));
  } catch {
    try {
      return run('git tag --list apk-*')
        .split('\n')
        .map((entry) => entry.replace('apk-', '').trim())
        .filter((entry) => parseVersion(entry));
    } catch {
      return [];
    }
  }
}

const published = publishedVersions().sort((a, b) => (higher(parseVersion(a), parseVersion(b)) ? -1 : 1));
const lastPublished = published[0] || null;
const lastParsed = lastPublished ? parseVersion(lastPublished) : null;
const alreadyPublished = published.includes(version);

// ── التقرير: بنقول بصوت عالي إيه اللي هيتبني ──────────────────────────────
const banner = [
  '',
  '════════════════════════════════════════════════════════',
  `  اللي هيتدفع ده هيبني: ${version} (versionCode ${versionCode})`,
  `  آخر إصدار منشور:      ${lastPublished ?? '—'}${lastParsed ? '' : ''}`,
  `  البناء هيتشغّل؟        ${buildTriggered === null ? 'مش معروف' : buildTriggered ? 'أيوه (.ci/build-apk اتغير)' : 'لأ (مفيش تغيير في .ci/build-apk)'}`,
  `  المتوقع:              ${expected ?? '—'}`,
  '════════════════════════════════════════════════════════',
].join('\n');
console.log(banner);

let blocked = false;

if (expected && expected !== version) {
  console.error(`\n✗ الدفعة مرفوضة: متوقع ${expected}، واللي هيتبني فعلاً ${version}.`);
  console.error('  الشجرة فيها نسخة تانية غير اللي انت قاصدها. صلّح app.json أو غيّر المتوقع.');
  blocked = true;
}

if (alreadyPublished && buildTriggered !== false) {
  console.error(`\n✗ الدفعة مرفوضة: ${version} اتنشرت قبل كده (apk-${version} موجود).`);
  console.error('  البناء هيفشل في version_guard على أي حال — بس الأفضل نوقفه هنا.');
  blocked = true;
}

if (lastParsed && !higher(parsed, lastParsed) && buildTriggered !== false) {
  console.error(`\n✗ الدفعة مرفوضة: ${version} مش أعلى من آخر إصدار منشور ${lastPublished}.`);
  blocked = true;
}

if (buildTriggered && !alreadyPublished && (!lastParsed || higher(parsed, lastParsed))) {
  console.log(`\n✓ تمام: الدفعة دي هتبني ${version} — وهو أعلى من ${lastPublished ?? 'لا شيء'} ومش منشور قبل كده.`);
}

if (blocked) {
  console.error('\nللدفع رغم كده: git push --no-verify (مش مستحب — ده اللي عمل المشكلة مرتين).\n');
  process.exit(1);
}

if (!buildTriggered) {
  console.log(`\n✓ الدفعة دي مش بتشغّل بناء. (app.json = ${version} — مش مهم هنا.)`);
}

process.exit(0);
