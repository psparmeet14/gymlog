/* Offline support: try the network first (so updates arrive), fall back to the cached copy. */
const CACHE = 'gymlog-v2';
const SHELL = ['./', 'index.html', 'styles.css', 'src/main.js', 'src/store.js', 'src/clock.js', 'src/snapshots.js', 'src/core/analysis.js', 'src/core/data.js', 'src/core/dates.js', 'src/core/defaults.js', 'src/core/numbers.js', 'src/core/progression.js', 'src/core/strength.js', 'src/ui/app.js', 'src/ui/backup.js', 'src/ui/charts.js', 'src/ui/common.js', 'src/ui/dialog.js', 'src/ui/history.js', 'src/ui/log.js', 'src/ui/plan.js', 'src/ui/progress.js', 'src/ui/recovery.js', 'src/ui/toast.js', 'src/ui/today.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 2500);
      const res = await fetch(req, { signal: ctl.signal });
      clearTimeout(timer);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      return (await cache.match(req, { ignoreSearch: true })) || (await cache.match('index.html')) || Response.error();
    }
  })());
});
