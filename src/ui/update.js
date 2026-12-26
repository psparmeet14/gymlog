// @ts-check
/* App updates. The service worker downloads a new version in the background; when it is ready this shows "Update ready · Reload".
   Reload switches to the new version and reloads the page. Nothing changes until the person taps it. */
import { toast } from './toast.js';

let reloading = false;
const supported = () =>
  'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost');

/** Registers the service worker and offers each new version once it is downloaded. */
export function watchForUpdates() {
  if (!supported()) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) location.reload();
  });
  navigator.serviceWorker
    .register('sw.js')
    .then(reg => {
      if (reg.waiting) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w)
          w.addEventListener('statechange', () => {
            if (w.state === 'installed') offer(w);
          });
      });
      // An installed app can stay open for days: look for a new version whenever it comes back to the screen.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    })
    .catch(() => {});
}

/** @param {ServiceWorker} worker  a new version, downloaded and waiting */
function offer(worker) {
  if (!navigator.serviceWorker.controller) return; // the first install: this page is already the current version
  toast('Update ready', 'Reload', () => switchTo(worker), 0);
}
/** @param {ServiceWorker} worker */
function switchTo(worker) {
  if (worker.state !== 'installed') {
    location.reload(); // it already took over (Reload was tapped in another tab), or a newer one replaced it
    return;
  }
  reloading = true;
  worker.postMessage('skipWaiting'); // the page reloads when the new version takes over (controllerchange)
}

/** Reloads with the newest version: checks for one first and switches to it if there is one. */
export async function reloadWithUpdate() {
  try {
    const reg = supported() ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) {
      await reg.update();
      const w = reg.waiting || (reg.installing && (await installed(reg.installing)));
      if (w && navigator.serviceWorker.controller) {
        switchTo(w);
        return;
      }
    }
  } catch (e) {
    /* offline or unsupported: a plain reload */
  }
  location.reload();
}
/** Resolves to the worker once it has installed, or null if it fails. @param {ServiceWorker} w @returns {Promise<ServiceWorker|null>} */
const installed = w =>
  new Promise(done => {
    const check = () => {
      if (w.state === 'installed') done(w);
      else if (w.state === 'redundant' || w.state === 'activated') done(null);
    };
    w.addEventListener('statechange', check);
    check();
  });
