#!/usr/bin/env node
// «نزل» = الرقم اللي الموقع بيخدمه من برّه، مش الريبو ومش الـCI.
//
// اللي حصل في ٠٫٤٨٥ و٠٫٤٨٦: خطوة build web فشلت، والموقع فضل على ٠٫٤٨٣، وإحنا
// قلنا «نزلت». السكربت ده بيسحب الموقع نفسه، بيقرا رقم النسخة من الـbundle
// الراجع، ولو مش نفس الرقم اللي في app.json بيفشل الجوب.
//
// الاستخدام: node scripts/check-live-version.mjs [--url https://zewoo.pages.dev]

import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const urlIndex = args.indexOf('--url');
const SITE = urlIndex >= 0 ? args[urlIndex + 1] : 'https://zewoo.pages.dev';
const want = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo.version;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function attempt() {
  const html = await fetch(`${SITE}/`, { headers: { 'cache-control': 'no-cache' } }).then((r) => r.text());
  const entry = (html.match(/\/_expo\/static\/js\/web\/entry-[a-f0-9]+\.js/) ?? [])[0];
  if (!entry) return { ok: false, why: 'no entry chunk in the live HTML' };
  const js = await fetch(`${SITE}${entry}`).then((r) => r.text());
  // الرقم في الباندل بيتكتب بصيغ مختلفة بعد الضغط (`"version":"0.4.90"` أو
  // `version:"0.4.90"` أو الرقم لوحده جوه إعدادات expo). أول نسخة من السكربت
  // كانت بتدور على الصيغة الأولى بس، ففشلت بناء سليم (٠٫٤٫٩٠) وهو منشور فعلًا.
  // فالمطابقة بقت على الرقم نفسه ككلمة كاملة.
  const served = new RegExp(`(^|[^0-9.])${want.replace(/\./g, '\\.')}([^0-9.]|$)`).test(js) ? want : null;
  return { ok: served === want, why: `live bundle does not mention ${want}`, entry };
}

for (let i = 1; i <= 12; i++) {
  try {
    const r = await attempt();
    if (r.ok) {
      console.log(`✓ ${SITE} is serving ${want} (${r.entry})`);
      process.exit(0);
    }
    console.log(`attempt ${i}: ${r.why}`);
  } catch (e) {
    console.log(`attempt ${i}: ${e.message}`);
  }
  await sleep(15000);
}

console.error(`✗ DEPLOY NOT LIVE: ${SITE} is not serving ${want}. This build did not reach the site.`);
process.exit(1);
