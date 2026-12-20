#!/usr/bin/env node
/**
 * مشغّل الفحوص: بيشغّل regression.sql، بيقرا سطر الـJSON اللي في آخره،
 * وبيكتب صف في public.regression_runs. بعد كده «قبل/بعد» بيبقى استعلام.
 *
 * الاستخدام:
 *   SUPABASE_DB_URL='postgresql://...' node supabase/tests/run-regression.mjs --source pre-migration
 *   SUPABASE_DB_URL='postgresql://...' node supabase/tests/run-regression.mjs --source post-migration
 *
 * الخروج بكود ١ لو أي فحص من نوع existing بقى أحمر (رجوع لورا).
 * الأحمر من نوع new مسموح: ده سلوك لسه ما اتبناش، ومسجّل في NOTES.md.
 */
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { Client } from 'pg';

const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.error('✗ مفيش SUPABASE_DB_URL. الفحوص ما اشتغلتش، ومفيش حاجة اتسجلت.');
  process.exit(2);
}

const arg = (name, fallback = null) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : (process.argv[i + 1] ?? fallback);
};
const source = arg('source', 'manual');
const note = arg('note', null);

const sha = (() => {
  try { return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch { return null; }
})();
const appVersion = (() => {
  try { return JSON.parse(readFileSync('app.json', 'utf8')).expo.version; } catch { return null; }
})();

const runFile = async (file) => {
  const sql = readFileSync(file, 'utf8');
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const res = await client.query(sql);
    const sets = Array.isArray(res) ? res : [res];
    const raw = sets.filter((r) => r.rows?.length).pop()?.rows?.[0]?.report;
    if (!raw) throw new Error(`مفيش تقرير في آخر ${file}`);
    return JSON.parse(raw);
  } finally {
    // لو الـSQL وقع قبل الـrollback، المعاملة بتتقفل مع الاتصال.
    await client.end().catch(() => {});
  }
};

// الفحوص + مصفوفة RLS بنفس المشغّل: القاعدة إن الاتنين يتشغّلوا مع كل بناء.
const report = await runFile('supabase/tests/regression.sql');
let rls = null;
try {
  rls = await runFile('supabase/tests/rls_matrix.sql');
} catch (e) {
  // الفشل لازم يقول سببه في الصف نفسه، مش في اللوج بس: صف «existing_failed=1»
  // من غير اسم الفحص ولا رسالة الخطأ بيخلّي اللي بيقرا الجدول يفتح اللوج كل مرة.
  const msg = (e && e.message ? e.message : String(e)).slice(0, 600);
  console.error(`✗ مصفوفة RLS ما اشتغلتش: ${msg}`);
  rls = {
    total: 0,
    passed: 0,
    failed: 0,
    existing_failed: 1,
    checks: [{ n: 0, kind: 'existing', step: `مصفوفة RLS ما اشتغلتش: ${msg}`, ok: false }],
  };
}

const prevFor = async (kind) => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  try {
    const r = await c.query(
      `select id, ran_at, failures from public.regression_runs
        where kind = $1 order by ran_at desc limit 1`, [kind]);
    return r.rows[0] ?? null;
  } finally {
    await c.end().catch(() => {});
  }
};

const record = async (kind, rep) => {
  const failures = rep.checks.filter((c) => !c.ok);
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  try {
    await c.query(
      `insert into public.regression_runs
         (kind, source, git_sha, app_version, total, passed, failed, existing_failed, failures, note)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
      [kind, source, sha, appVersion, rep.total, rep.passed, rep.failed, rep.existing_failed, JSON.stringify(failures), note]
    );
  } finally {
    await c.end().catch(() => {});
  }
};

const prev = await prevFor('regression');
const prevRls = await prevFor('rls');
await record('regression', report);
await record('rls', rls);

const failures = report.checks.filter((c) => !c.ok);
const rlsFailures = rls.checks.filter((c) => !c.ok);

console.log(`\nالفحوص: ${report.total} · أخضر ${report.passed} · أحمر ${report.failed} · (existing أحمر ${report.existing_failed})`);
console.log(`اتسجلت: source=${source} sha=${sha ?? '—'} version=${appVersion ?? '—'}`);
for (const f of failures) console.log(`  ✗ [${f.kind}] ${f.n}. ${f.step}`);

if (prev) {
  const before = new Map((prev.failures ?? []).map((f) => [f.n, f]));
  const newlyRed = failures.filter((f) => f.kind === 'existing' && !before.has(f.n));
  if (newlyRed.length) {
    console.log('\nرجوع لورا — فحوص كانت أخضر وبقت حمر:');
    for (const f of newlyRed) console.log(`  ✗ ${f.step}`);
  }
}

console.log(`\nمصفوفة RLS: ${rls.total} · أخضر ${rls.passed} · أحمر ${rls.failed} · (existing أحمر ${rls.existing_failed})`);
for (const f of rlsFailures) console.log(`  ✗ [rls:${f.kind}] ${f.n}. ${f.step}`);
if (prevRls) {
  const before = new Set((prevRls.failures ?? []).map((f) => f.n));
  const newlyRed = rlsFailures.filter((f) => f.kind === 'existing' && !before.has(f.n));
  if (newlyRed.length) {
    console.log('\nرجوع لورا في RLS — حاجات كانت أخضر وبقت حمر:');
    for (const f of newlyRed) console.log(`  ✗ ${f.step}`);
  }
}

if (report.existing_failed > 0 || rls.existing_failed > 0) {
  console.log('\n✗ فحص موجود بقى أحمر (فحوص أو RLS). البوابة بتقفل.');
  process.exit(1);
}
console.log('\n✓ مفيش فحص موجود اتكسر، ولا دور كسر حدوده.');
