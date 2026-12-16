#!/usr/bin/env node
/**
 * A tiny static server for checking the web export locally, with no extra
 * dependency: `npm run build:web && npm run serve:web`.
 *
 * It mirrors what Cloudflare Pages does for this app: unknown paths fall back
 * to index.html so the router can handle them, and sw.js is never cached.
 *
 * Usage: node scripts/serve-web.mjs [dir] [port]
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'dist');
const port = Number(process.argv[3] ?? 8080);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function send(res, status, file) {
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  const headers = { 'Content-Type': type };
  if (file.endsWith('sw.js') || file.endsWith('.webmanifest') || file.endsWith('index.html')) {
    headers['Cache-Control'] = 'no-cache';
  }
  res.writeHead(status, headers);
  createReadStream(file).pipe(res);
}

createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const candidate = join(root, normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  const file = existsSync(candidate) && statSync(candidate).isFile() ? candidate : join(root, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found. Run `npm run build:web` first.');
    return;
  }
  send(res, 200, file);
}).listen(port, () => {
  console.log(`serving ${root} on http://localhost:${port}`);
});
