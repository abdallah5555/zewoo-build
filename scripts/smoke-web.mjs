// فحص قبل النشر: التطبيق المتبني بيفتح فعلاً ولا واقف على السبينر؟
//
// الليلة دي النشر عدّى والموقع فضل بيوري سبينر لأن البيلد طلع من غير
// Supabase URL/anon key، والـgrep على الـbundle ما لاحظش حاجة. الفحص ده
// بيحمّل الصفحة في كروم حقيقي ويفشل الجوب لو التطبيق ما فتحش.
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import puppeteer from 'puppeteer-core';

const dist = process.argv[2] ?? 'dist';
const port = 4173;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = join(dist, normalize(url).replace(/^(\.\.[/\\])+/, ''));
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});

const chrome =
  process.env.CHROME_PATH ??
  ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium'].find(
    (p) => existsSync(p),
  );

function fail(message) {
  console.error('SMOKE FAIL: ' + message);
  process.exitCode = 1;
}

if (!existsSync(join(dist, 'index.html'))) {
  console.error('SMOKE FAIL: ' + dist + '/index.html is missing');
  process.exit(1);
}
if (!chrome) {
  console.error('SMOKE FAIL: no chrome binary found on this runner');
  process.exit(1);
}

await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

let browser;
try {
  console.log('chrome:', chrome);
  // نسخ puppeteer-core بتختلف في شكل headless، فبنجرب الجديد وبعدها البوليان.
  try {
    browser = await puppeteer.launch({
      executablePath: chrome,
      headless: 'new',
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
  } catch (error) {
    console.log('headless:"new" failed (' + String(error).slice(0, 120) + '), retrying with true');
    browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
  }
  const page = await browser.newPage();
  const errors = [];
  const failedRequests = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (!url.startsWith('http://127.0.0.1')) failedRequests.push(url + ' ' + (request.failure()?.errorText ?? ''));
  });

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });

  // السبينر بيقول «النت بطيء شوية» لو الإقلاع ما خلصش. بنستنى لحد 45 ثانية
  // وبعدها بنقرر: يا إما الشاشة اتغيرت، يا إما التطبيق واقف.
  const deadline = Date.now() + 45000;
  let text = '';
  while (Date.now() < deadline) {
    text = await page.evaluate(() => document.body?.innerText ?? '');
    if (text.trim().length > 0 && !/النت بطيء|استنى ثانية/.test(text)) break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  const rootChildren = await page.evaluate(() => document.getElementById('root')?.childElementCount ?? 0);
  const bootSplash = /النت بطيء|استنى ثانية/.test(text);

  console.log('--- smoke report ---');
  console.log('body:', JSON.stringify(text.slice(0, 160)));
  console.log('root children:', rootChildren);
  console.log('page errors:', errors.slice(0, 3));
  console.log('failed requests:', failedRequests.slice(0, 5));

  if (bootSplash) fail('the app is still on the boot splash after 45s');
  if (rootChildren === 0) fail('the app rendered nothing into #root');
  if (errors.length > 0) fail('the app threw: ' + errors[0]);
} catch (error) {
  fail(String(error));
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
