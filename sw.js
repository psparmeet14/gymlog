// @ts-check
/// <reference lib="webworker" />
/* Offline support. Every file the app loads is kept in one cache per version and served from it, so the app opens at once, with or without a network.
   A new version is downloaded in the background, all of its files together, and waits until the person taps Reload in the "Update ready" notice
   (or every Gymlog tab is closed). VERSION is filled in from the files' contents when the site is built (tools/build.mjs), so it changes whenever
   a shipped file does. SHELL must name every file the app loads; tests/unit/shell.test.mjs checks it. */
const VERSION = 'dev';
const CACHE = 'gymlog-' + VERSION;
const SHELL = [
  './',
  'index.html',
  'learn.html',
  'privacy.html',
  'styles.css',
  'manifest.webmanifest',
  'icon-180.png',
  'icon-512.png',
  'src/main.js',
  'src/store.js',
  'src/clock.js',
  'src/firebase-config.js',
  'src/firebase.js',
  'src/snapshots.js',
  'src/sync.js',
  'src/core/analysis.js',
  'src/core/calendar.js',
  'src/core/data.js',
  'src/core/dates.js',
  'src/core/defaults.js',
  'src/core/edit.js',
  'src/core/goals.js',
  'src/core/numbers.js',
  'src/core/progression.js',
  'src/core/rest.js',
  'src/core/strength.js',
  'src/core/sync.js',
  'src/core/templates.js',
  'src/ui/advice.js',
  'src/ui/app.js',
  'src/ui/ask.js',
  'src/ui/awake.js',
  'src/ui/backup.js',
  'src/ui/calendar.js',
  'src/ui/charts.js',
  'src/ui/common.js',
  'src/ui/dialog.js',
  'src/ui/exercise.js',
  'src/ui/history.js',
  'src/ui/learn.js',
  'src/ui/log.js',
  'src/ui/plan.js',
  'src/ui/progress.js',
  'src/ui/recovery.js',
  'src/ui/refresh.js',
  'src/ui/sound.js',
  'src/ui/sync.js',
  'src/ui/templates.js',
  'src/ui/timer.js',
  'src/ui/toast.js',
  'src/ui/today.js',
  'src/ui/update.js',
  'src/ui/versions.js',
];
const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

sw.addEventListener('install', e => {
  e.waitUntil(
    (async () => {
      // The version before this one fetched from the network first, so the page already runs the new files: take over straight away.
      const fromNetworkFirst = await caches.has('gymlog-v2');
      try {
        // All or nothing, and past the browser's HTTP cache, so one version's files are never mixed with another's.
        await (await caches.open(CACHE)).addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
      } catch (err) {
        await caches.delete(CACHE);
        throw err; // install fails; the current version stays and the browser tries again later
      }
      if (fromNetworkFirst) await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener('activate', e => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('gymlog-') && k !== CACHE) await caches.delete(k);
      await sw.clients.claim(); // after the first install, the open page works offline without a reload
    })(),
  );
});

sw.addEventListener('message', e => {
  if (e.data === 'skipWaiting') sw.skipWaiting();
});

sw.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('.ics')) return; // calendar files: the phone's calendar needs them from the site itself
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit =
        (await cache.match(req, { ignoreSearch: true })) ||
        (req.mode === 'navigate' ? await cache.match('./') : undefined);
      return hit || fetch(req);
    })(),
  );
});
