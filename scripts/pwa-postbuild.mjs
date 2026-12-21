#!/usr/bin/env node
/**
 * Runs after `expo export --platform web`.
 *
 * Expo's single-page export writes index.html and the hashed bundle, but knows
 * nothing about a PWA. This script:
 *   1. copies the manifest, service worker, icons and _redirects/_headers into
 *      dist (Expo copies public/ itself; this re-checks it landed),
 *   2. injects scripts/pwa-head.html into dist/index.html and sets the document
 *      language to Arabic and the direction to right-to-left (Expo writes lang="en"),
 *   3. stamps a build id into the service worker so its cache moves with the
 *      deploy,
 *   4. fails loudly if anything the PWA needs is missing or the wrong size.
 *
 * Usage: node scripts/pwa-postbuild.mjs [distDir]
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const dist = resolve(process.argv[2] ?? 'dist');
const publicDir = resolve('public');
const headFile = resolve('scripts/pwa-head.html');
const splashFile = resolve('scripts/pwa-splash.html');
const problems = [];
const notes = [];

function need(path, label = path) {
  if (!existsSync(path)) {
    problems.push(`missing: ${label}`);
    return false;
  }
  return true;
}

if (!need(dist, 'dist/ (run `npx expo export --platform web` first)')) {
  console.error('pwa-postbuild: nothing to do, dist/ does not exist.');
  process.exit(1);
}

// 1. public/ -> dist/. Expo copies public/ for web exports; this makes the step
// explicit and survives that behaviour changing.
const files = [
  'manifest.webmanifest',
  'sw.js',
  '_redirects',
  '_headers',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon-180.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
  'splash/splash-1170x2532.png',
  'splash/splash-1179x2556.png',
  'splash/splash-1290x2796.png',
  'splash/splash-1284x2778.png',
  'splash/splash-1125x2436.png',
  'splash/splash-828x1792.png',
  'splash/splash-750x1334.png',
];

for (const file of files) {
  const source = join(publicDir, file);
  const target = join(dist, file);
  if (!need(source, `public/${file}`)) continue;
  if (!existsSync(target) || statSync(source).mtimeMs > statSync(target).mtimeMs) {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
    notes.push(`copied ${file}`);
  }
}

// 2. Head tags and document language.
const indexPath = join(dist, 'index.html');
if (need(indexPath, 'dist/index.html')) {
  let html = readFileSync(indexPath, 'utf8');
  if (!html.includes('name="theme-color"')) {
    if (!need(headFile, 'scripts/pwa-head.html')) {
      // nothing to inject
    } else {
      const head = readFileSync(headFile, 'utf8');
      html = html.replace(/<html([^>]*)>/, (_match, attrs) => {
        const rest = attrs.replace(/\slang="[^"]*"/, '').replace(/\sdir="[^"]*"/, '');
        return `<html${rest} lang="ar" dir="rtl">`;
      });
      html = html.replace(
        /<meta name="viewport"[^>]*>/,
        '<meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />',
      );
      html = html.replace('</head>', `${head}\n</head>`);
      notes.push('injected the PWA head into index.html');
    }
  }

  // preload لحزم الجافاسكريبت: السكربتات في آخر الـbody بـdefer، فالمتصفح
  // ما بيبدأش تحميلها غير بعد ما يوصل لها في الـparse. سطر preload في الـhead
  // بيخلي التحميل يبدأ من أول الصفحة. الأسماء فيها hash، فبتتقري من الـHTML
  // نفسه — مش مكتوبة بإيد.
  if (!html.includes('rel="preload" as="script"')) {
    const chunks = [...html.matchAll(/src="(\/_expo\/static\/js\/web\/(?:entry|__common)-[^"]+\.js)"/g)].map((m) => m[1]);
    if (chunks.length > 0) {
      const links = chunks.map((href) => `<link rel="preload" as="script" href="${href}" crossorigin>`).join('\n');
      html = html.replace('</head>', `${links}\n</head>`);
      notes.push(`preloaded ${chunks.length} js chunks`);
    } else {
      notes.push('no entry/__common chunk found to preload');
    }
  }

  // أول إطار: شاشة البداية بتترسم بالـ HTML قبل أي JavaScript،
  // والتطبيق بيشيلها أول ما يجهز. مستقلة عن الهيد، وبتتكرر بأمان.
  if (need(splashFile, 'scripts/pwa-splash.html') && !html.includes('id="boot-splash"')) {
    const splash = readFileSync(splashFile, 'utf8');
    if (html.includes('<div id="root"></div>')) {
      // بعد #root مش قبله: السكربت بيدوّر على #root، ولو كان قبله بيلاقيه فاضي
      // ويسيب الغطا على الشاشة للأبد.
      html = html.replace('<div id="root"></div>', `<div id="root"></div>\n    ${splash}`);
      notes.push('injected the first-frame splash');
    } else {
      problems.push('could not find <div id="root"></div> to put the splash before');
    }
  }

  writeFileSync(indexPath, html);
}

const indexHtml = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';

// 3. Build id in the service worker.
const buildId = createHash('sha256').update(indexHtml).digest('hex').slice(0, 12);
const swPath = join(dist, 'sw.js');
if (existsSync(swPath)) {
  const sw = readFileSync(swPath, 'utf8');
  const stamped = sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${buildId}';`);
  if (!stamped.includes(`'${buildId}'`)) problems.push('could not stamp the build id into sw.js');
  writeFileSync(swPath, stamped);
}

// 4. What the head must contain for a home-screen install to work.
const headChecks = [
  ['manifest link', /<link[^>]+rel="manifest"[^>]+href="\/manifest\.webmanifest"/],
  ['theme-color', /<meta[^>]+name="theme-color"[^>]+content="#1f3754"/i],
  ['apple-touch-icon', /<link[^>]+rel="apple-touch-icon"[^>]+href="\/icons\/apple-touch-icon-180\.png"/],
  ['apple standalone flag', /<meta[^>]+name="apple-mobile-web-app-capable"[^>]+content="yes"/],
  ['startup image', /rel="apple-touch-startup-image"/],
  ['service worker registration', /navigator\.serviceWorker\.register\('\/sw\.js'\)/],
  ['viewport-fit', /viewport-fit=cover/],
  ['arabic language', /<html[^>]+lang="ar"/],
  ['right-to-left direction', /<html[^>]+dir="rtl"/],
];
for (const [label, pattern] of headChecks) {
  if (!pattern.test(indexHtml)) problems.push(`index.html is missing ${label}`);
}

// 5. PNG sizes, read straight from the file header.
function pngSize(path) {
  const buffer = readFileSync(path);
  if (buffer.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const expected = {
  'icons/icon-192.png': 192,
  'icons/icon-512.png': 512,
  'icons/icon-maskable-512.png': 512,
  'icons/apple-touch-icon-180.png': 180,
};
for (const [file, size] of Object.entries(expected)) {
  const path = join(dist, file);
  if (!existsSync(path)) {
    problems.push(`missing from dist: ${file}`);
    continue;
  }
  const actual = pngSize(path);
  if (!actual) problems.push(`${file} is not a PNG`);
  else if (actual.width !== size || actual.height !== size) {
    problems.push(`${file} is ${actual.width}x${actual.height}, expected ${size}x${size}`);
  }
}

// 6. The manifest itself.
const manifestPath = join(dist, 'manifest.webmanifest');
if (existsSync(manifestPath)) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    problems.push(`manifest.webmanifest is not valid JSON: ${error.message}`);
  }
  if (manifest) {
    if (manifest.name !== 'زيو دليفري') problems.push(`manifest name is "${manifest.name}", expected "زيو دليفري"`);
    if (manifest.display !== 'standalone') problems.push('manifest display is not standalone');
    // الجذر بقى صفحة التحميل، فالتطبيق المثبت لازم يفتح على مسار التطبيق نفسه
    // (/sign-in) وإلا أي حد مثبّت التطبيق على شاشته الرئيسية كان هيفتح على صفحة
    // التحميل بدل التطبيق. الفحص بيمنع رجوعها لـ«/» بالغلط.
    if (manifest.start_url !== '/sign-in') {
      problems.push(`manifest start_url is "${manifest.start_url}", expected "/sign-in" (the root is the download page)`);
    }
    const sizes = new Set((manifest.icons ?? []).map((icon) => icon.sizes));
    if (!sizes.has('192x192') || !sizes.has('512x512')) problems.push('manifest needs 192 and 512 icons');
    for (const icon of manifest.icons ?? []) {
      if (!existsSync(join(dist, icon.src))) problems.push(`manifest icon missing from dist: ${icon.src}`);
    }
  }
}

// 7. A rough weight check, so a broken bundle is noticed here and not on a phone.
const bundleDir = join(dist, '_expo/static/js/web');
if (existsSync(bundleDir)) {
  const bundleFiles = readdirSync(bundleDir);
  const total = bundleFiles.reduce((sum, file) => sum + statSync(join(bundleDir, file)).size, 0);
  notes.push(`web bundle: ${(total / 1024 / 1024).toFixed(1)} MB across ${bundleFiles.length} files`);
}

if (notes.length) console.log(notes.join('\n'));
if (problems.length) {
  console.error(`\npwa-postbuild: ${problems.length} problem(s)`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`pwa-postbuild: ok, build id ${buildId}`);
