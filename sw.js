/*
 * زيو دليفري — service worker
 *
 * Its only job is to make the installed app open without a connection: the
 * shell and the static bundle are cached, everything else goes to the network.
 *
 * Rules it follows:
 *  - Only same-origin GETs are touched. Supabase (auth, REST, realtime),
 *    map tiles and any other cross-origin call go straight to the network.
 *  - A page load is network-first, so a new deploy is picked up as soon as the
 *    phone is online; the cached shell is only used when the network fails.
 *  - Hashed build files under /_expo/static/ are cache-first, because their
 *    name changes whenever their content does.
 *  - Bumping VERSION throws the old caches away. scripts/pwa-postbuild.mjs
 *    stamps a build id here on every export.
 */
const VERSION = '7baf4429bc99';
const SHELL_CACHE = `delivery-shell-${VERSION}`;
const ASSET_CACHE = `delivery-assets-${VERSION}`;

const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon-180.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/_expo/static/') ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/splash/')
  );
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;

  // Page loads: fresh copy when online, cached shell when not.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (!response.ok) return response;
          const copy = response.clone();
          const html = await response.clone().text().catch(() => '');
          const entry = (html.match(/entry-([a-f0-9]+)\.js/) || [])[1] || '';
          // الصفحة اللي جاية من الشبكة ممكن تكون نسخة أحدث من نسخة الـSW اللي
          // شغّال دلوقتي. لو كده، الكاش القديم بيتشال قبل ما الصفحة تطلب أي
          // ملف: ملف بنفس الاسم من نسختين مختلفتين = «موديول مجهول» وصفحة ميتة.
          if (entry) {
            const shellCache = await caches.open(SHELL_CACHE);
            const seen = await shellCache.match('/__build-entry');
            const seenEntry = seen ? await seen.text() : '';
            if (seenEntry !== entry) {
              await caches.delete(ASSET_CACHE);
              await shellCache.put('/__build-entry', new Response(entry));
            }
          }
          caches
            .open(SHELL_CACHE)
            .then((cache) => cache.put('/', copy))
            .catch(() => undefined);
          return response;
        })
        .catch(async () => (await caches.match('/')) || (await caches.match(request)) || Response.error()),
    );
    return;
  }

  // Hashed build files: cache-first.
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches
                .open(ASSET_CACHE)
                .then((cache) => cache.put(request, copy))
                .catch(() => undefined);
            }
            return response;
          }),
      ),
    );
    return;
  }

  // Anything else same-origin: network-first, cache as a fallback.
  event.respondWith(
    fetch(request).catch(async () => (await caches.match(request)) || Response.error()),
  );
});
