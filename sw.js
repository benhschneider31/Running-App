/* Running HQ service worker: lets the app open with no connection.
   Network first, so you always get the latest version when online; the last
   copy of every file is kept and used when offline. Your data isn't touched:
   it lives in IndexedDB, not in this cache. */
const CACHE = 'running-hq-v1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/styles.css',
  'js/util.js', 'js/db.js', 'js/fit.js', 'js/importers.js', 'js/metrics.js', 'js/charts.js',
  'js/ui.js', 'js/backup.js', 'js/cloud.js', 'js/pwa.js', 'js/app.js',
  'js/views/dashboard.js', 'js/views/week.js', 'js/views/runs.js', 'js/views/mileage.js',
  'js/views/performance.js', 'js/views/plan.js', 'js/views/races.js', 'js/views/shoes.js', 'js/views/settings.js',
  'icons/favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((p) => new Request(p, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(networkFirst(req, e));
});

/** Fresh copy when the network answers; the saved copy when it fails, or after
    4 seconds on a slow connection (the fresh copy is still saved for next time). */
async function networkFirst(req, e) {
  const cache = await caches.open(CACHE);
  const cached = () => cache.match(req, { ignoreSearch: true })
    .then((hit) => hit || (req.mode === 'navigate' ? cache.match('index.html') : undefined));
  const network = fetch(req, { cache: 'no-cache' }).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  e.waitUntil(network.catch(() => {})); // keep saving the fresh copy even if the saved one was used
  const slow = new Promise((resolve) => setTimeout(resolve, 4000)).then(cached);
  try {
    return await Promise.race([network, slow.then((hit) => hit || network)]);
  } catch (err) {
    const hit = await cached();
    if (hit) return hit;
    throw err;
  }
}
