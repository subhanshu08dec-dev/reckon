/// <reference lib="webworker" />
/** The build fills these in: a hash of all files, and the files themselves. */
declare const __PRECACHE__: string[];
declare const __CACHE__: string;

const sw = self as unknown as ServiceWorkerGlobalScope;
const PREFIX = 'reckon-';

sw.addEventListener('install', (event) => {
  // Every file or none: a half-downloaded update never replaces a working app.
  event.waitUntil(caches.open(__CACHE__).then((cache) => cache.addAll(__PRECACHE__.map((url) => new Request(url, { cache: 'reload' })))));
});
sw.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== __CACHE__) await caches.delete(key);
    await sw.clients.claim();
  })());
});
// A new version waits until the app says so. It never swaps files in the middle of a round.
sw.addEventListener('message', (event) => { if (event.data === 'activate') void sw.skipWaiting(); });

sw.addEventListener('fetch', (event) => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('/version.json')) return;
  event.respondWith((async () => {
    const cache = await caches.open(__CACHE__);
    const hit = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true });
    return hit ?? fetch(request);
  })());
});
