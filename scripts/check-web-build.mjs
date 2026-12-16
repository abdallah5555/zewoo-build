// بوابة نشر حتمية: تتأكد إن الـbundle اللي اتبنى فيه إعدادات الباك-إند فعلاً.
//
// الليلة اللي فاتت البيلد طلع من غير EXPO_PUBLIC_SUPABASE_URL وanon key،
// والموقع نشر وطلع سبينر. الفحص ده مش محتاج متصفح ومش بيتعب، وبيمنع النشر
// لو الإعدادات ناقصة — ودي الحاجة الوحيدة اللي اتسببت في عطل حقيقي.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? 'dist';
const problems = [];

if (!existsSync(join(dist, 'index.html'))) problems.push(`${dist}/index.html is missing`);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const info = statSync(full);
    if (info.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const files = existsSync(dist) ? walk(dist) : [];
const js = files.filter((file) => file.endsWith('.js'));
const totalJs = js.reduce((size, file) => size + statSync(file).size, 0);

if (js.length === 0) problems.push('no JavaScript was produced');
if (totalJs < 500_000) problems.push(`the JavaScript bundle is only ${totalJs} bytes`);

const supabaseUrl = 'supabase.co';
const configured = js.some((file) => readFileSync(file, 'utf8').includes(supabaseUrl));
if (!configured) {
  problems.push('the bundle carries no Supabase URL: EXPO_PUBLIC_SUPABASE_URL was not set at build time');
}

// ——— الحارس اللي اتولد الليلة: الحاجات الأربعة اللي بتضيع في التنضيف ———
// كل واحدة منها كانت عطل حقيقي، وكل واحدة شكلها تفصيلة صغيرة. الفحص هنا
// بيمنع البيلد لو رجعوا تاني، بدل ما نكتشفهم من تليفون حد.
const bundle = js.map((file) => readFileSync(file, 'utf8')).join('\n');

// ١) إعادة تحميل واحدة محروسة عند فشل تحميل جزء من الحزمة.
if (!bundle.includes('delivery.chunkreload.at')) {
  problems.push('the chunk-reload guard is missing from the bundle: a page left open across a deploy will die instead of reloading once');
}

// ٢) الـservice worker بيمسح الكاش القديم لما رقم البناء يتغير.
const swPath = join(dist, 'sw.js');
if (!existsSync(swPath)) {
  problems.push('sw.js is missing: the installed app cannot open offline');
} else {
  const sw = readFileSync(swPath, 'utf8');
  if (!sw.includes('__build-entry')) problems.push('sw.js no longer reads /__build-entry: a stale bundle will be served after a deploy');
  if (!sw.includes('caches.delete')) problems.push('sw.js no longer deletes old caches');
}

// ٣) شاشة المندوب: شغله الحالي بيتحمّل قبل السلات، وكل نداء بيسقط لوحده.
const courierScreen = join('app', '(courier)', 'courier.tsx');
if (existsSync(courierScreen)) {
  const src = readFileSync(courierScreen, 'utf8');
  const active = src.indexOf('myActiveBaskets(');
  const feed = src.indexOf('basketFeed()');
  if (active === -1) problems.push('the courier screen no longer loads myActiveBaskets');
  else if (feed !== -1 && feed < active) {
    problems.push('the courier screen loads basketFeed before myActiveBaskets again: one slow feed will empty the order list');
  }
  if (feed !== -1 && !/basketFeed\(\)[^;]*\.catch/.test(src)) {
    problems.push('basketFeed() has no .catch: a slow feed will stop the courier screen from loading the rest');
  }
}

// ٤) اتجاه الصفوف: dirRow هو اللي بيقلبها على الويب، مش flexDirection ثابت.
const i18n = join('src', 'lib', 'i18n.tsx');
if (existsSync(i18n)) {
  const src = readFileSync(i18n, 'utf8');
  if (!/row:\s*\{[^}]*flexDirection/.test(src)) problems.push('the dirRow helper is missing from i18n: rows will mirror for iPhone PWA users');
}

console.log(`check-web-build: ${files.length} files, ${js.length} js, ${totalJs} bytes of js`);
if (problems.length > 0) {
  for (const problem of problems) console.error('CHECK FAIL: ' + problem);
  process.exit(1);
}
console.log('check-web-build: ok');
