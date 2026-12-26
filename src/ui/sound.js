// @ts-check
/* The signal at the end of a rest: three short tones, and a vibration where the device has one. */
import { now } from '../clock.js';

/** @type {AudioContext|null} */
let ctx = null;

/** Gets sound ready. Browsers only allow it from a tap, so this runs when a set is ticked. */
export function primeSound() {
  try {
    const session = /** @type {any} */ (navigator).audioSession;
    if (session) session.type = 'ambient'; // iPhone: play along with music instead of stopping it
    ctx = ctx || new AudioContext();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch (e) {
    /* no sound in this browser: the timer still shows */
  }
}
/** Lets go of the sound when the workout is over. */
export function endSound() {
  if (ctx) ctx.close().catch(() => {});
  ctx = null;
}

export const canVibrate = () => 'vibrate' in navigator;
export function ring() {
  if (canVibrate()) navigator.vibrate([200, 100, 200]);
  if (!ctx) return;
  if (ctx.state === 'running') tones();
  else {
    // After a phone call or a locked screen the sound may need waking. Too late is worse than not at all.
    const at = now();
    ctx.resume().then(
      () => now() - at < 2000 && tones(),
      () => {},
    );
  }
}
function tones() {
  for (const i of [0, 1, 2]) {
    const t = ctx.currentTime + i * 0.25,
      tone = ctx.createOscillator(),
      level = ctx.createGain();
    tone.frequency.value = 880;
    level.gain.setValueAtTime(0.0001, t);
    level.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    level.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    tone.connect(level).connect(ctx.destination);
    tone.start(t);
    tone.stop(t + 0.2);
  }
}
