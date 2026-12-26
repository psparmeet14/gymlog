// @ts-check
/* Keeps the screen on during a workout, where the browser can. The browser lets go whenever the app leaves the screen,
   so it is asked again when the app comes back (refreshTimer in timer.js), and on the next tap if that didn't work. */

/** @type {WakeLockSentinel|null} */
let lock = null;
let wanted = false,
  asking = false;
export const canKeepAwake = () => 'wakeLock' in navigator;

/** @param {boolean} on */
export function keepAwake(on) {
  wanted = on;
  if (on) request();
  else if (lock) lock.release().catch(() => {});
}
async function request() {
  if (!wanted || lock || asking || !canKeepAwake() || document.visibilityState !== 'visible') return;
  asking = true;
  try {
    const got = await navigator.wakeLock.request('screen');
    lock = got;
    got.addEventListener('release', () => {
      if (lock === got) lock = null;
    });
    if (!wanted) got.release().catch(() => {}); // the workout ended while the browser was answering
  } catch (e) {
    /* refused, e.g. in low power mode */
  } finally {
    asking = false;
  }
}
document.addEventListener('click', request);
