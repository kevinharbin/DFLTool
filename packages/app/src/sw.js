/**
 * The service worker: keeps the app itself (pages, scripts, icons) so it opens with no network.
 * The build (vite.config.ts, offlinePlugin) fills in VERSION and ASSETS; this file is not bundled.
 * Built-in packs under packs/ are never cached here: they always come from the network. Packs the
 * player loads are kept by the page itself (packio.ts, "My packs").
 * A new version installs in the background and takes over the next time the app is opened, or at once
 * when the page asks (the play page's Update ready button posts 'skipWaiting').
 */
const VERSION = '__VERSION__';
const ASSETS = /* ASSETS */ [];
const CACHE = `dfl-app-${VERSION}`;

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache (GitHub Pages lets it keep files 10 minutes), so a page
  // from the last version is never stored with this version's scripts.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('dfl-app-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (path.startsWith('packs/')) return;
  e.respondWith(
    caches.open(CACHE).then(async (c) => (await c.match(req, { ignoreSearch: true, ignoreVary: true })) ?? (path === '' ? await c.match('index.html') : undefined) ?? fetch(req)),
  );
});
