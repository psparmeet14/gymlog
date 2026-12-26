// @ts-check
/* The bar above the tabs on Today: sets done, minutes, sessions this week and the rest timer. It redraws from saved times,
   so it is right again as soon as the app is back on the screen. Also decides when the screen stays on. */
import { doneCount } from '../core/progression.js';
import { restOf, restLeft, addRest, clockText, minutesIn, isUnderway } from '../core/rest.js';
import * as store from '../store.js';
import { S, save } from '../store.js';
import { now } from '../clock.js';
import { $, plural } from './common.js';
import { weekCounts } from './log.js';
import { keepAwake } from './awake.js';
import { primeSound, endSound, ring } from './sound.js';
/** @import { Draft } from '../core/data.js' */

/** A rest that ended longer ago than this, while the app was away, ends without a sound. */
const RING_WITHIN = 10_000;
/** @type {any} */
let timer = null;
/** When the running rest ends, in ms, so it rings once. @type {number|null} */
let due = null;

/** The bar's HTML. refreshTimer() fills in the numbers. @param {Draft} d */
export function dockHtml(d) {
  const week = weekCounts(1)[0].n;
  return `<div id="dock"><div class="rest" id="rest" hidden><span id="restlabel" role="status"></span><b class="big" id="restleft" role="timer"></b><button class="btn" data-act="restmore">+30 s</button><button class="btn" id="restskip" data-act="restskip"></button></div>
    <div class="sofar"><div class="grow"><p class="num" id="sofar"></p>${d.editId ? '' : `<p class="small ink2">${week} of ${plural(S.settings.target, 'session')} this week</p>`}</div><button class="primary" data-act="finish">Finish</button></div></div>`;
}

/** Brings the bar, the sound and the screen lock up to date. Runs after every draw, tick and return to the app, and then by itself while there is something to count. */
export function refreshTimer() {
  clearTimeout(timer);
  const d = store.recovery ? null : S.draft,
    t = now(),
    rest = restOf(d, t),
    left = rest ? restLeft(rest, t) : 0,
    going = isUnderway(d, t);
  if (d && $('#dock')) draw(d, !!rest, left, t);
  document.documentElement.style.setProperty('--dock', `${$('#dock') ? $('#dock').offsetHeight : 0}px`);

  if (rest && left <= 0 && due !== null && t - due < RING_WITHIN && S.settings.sound) ring();
  due = left > 0 ? rest.from + rest.secs * 1000 : null;
  keepAwake(going && S.settings.awake);
  if (!going) endSound();
  if (rest) timer = setTimeout(refreshTimer, 1000 - ((t - rest.from) % 1000));
  else if (going) timer = setTimeout(refreshTimer, 60_000 - ((t - d.started) % 60_000));
}
/** @param {Draft} d @param {boolean} resting @param {number} left @param {number} t */
function draw(d, resting, left, t) {
  const set = (id, text) => {
    const el = $(id);
    if (el.textContent !== text) el.textContent = text;
  };
  $('#rest').hidden = !resting;
  $('#rest').classList.toggle('over', resting && left <= 0);
  if (resting) {
    set('#restlabel', left > 0 ? 'Rest' : 'Rest over');
    set('#restleft', left > 0 ? clockText(left) : '');
    set('#restskip', left > 0 ? 'Skip' : 'Close');
  }
  const all = d.items.reduce((n, it) => n + it.sets.length, 0),
    minutes = minutesIn(d, t);
  set('#sofar', `${doneCount(d)} of ${plural(all, 'set')}${minutes === null ? '' : ` · ${minutes} min`}`);
}

export const actions = {
  restmore() {
    const rest = restOf(S.draft, now());
    if (rest) S.draft.rest = addRest(rest, now());
    if (S.settings.sound) primeSound();
    save();
    refreshTimer();
  },
  restskip() {
    delete S.draft.rest;
    save();
    refreshTimer();
  },
};

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshTimer();
});
window.addEventListener('resize', refreshTimer);
