// @ts-check
/* Toast: a short message with an optional action, e.g. Undo. */
import { $, esc } from './common.js';

/** @typedef {{ text: string, label?: string, action?: () => void, ms: number }} Toast */
/** @type {any} */
let timer = null;
/** The message on the screen, and one that stays until tapped and comes back after it. @type {Toast|null} */
let shown = null,
  under = null;

/**
 * @param {string} text
 * @param {string} [label]  action button
 * @param {() => void} [action]
 * @param {number} [ms]  how long it stays (0: until tapped); by default 8 s with an action, else long enough to read
 */
export function toast(text, label, action, ms = label ? 8000 : Math.max(4000, text.length * 70)) {
  if (shown && shown.ms === 0 && shown.text !== text) under = shown;
  show({ text, label, action, ms });
}
/** @param {Toast|null} t */
function show(t) {
  const el = $('#toast');
  clearTimeout(timer);
  shown = t;
  el.innerHTML = t
    ? `<span>${esc(t.text)}</span>${t.label ? `<button data-act="toastact">${esc(t.label)}</button>` : ''}`
    : '';
  el.hidden = !t;
  if (t && t.ms) timer = setTimeout(hide, t.ms);
  // Rows being entered are kept clear of it (scroll-padding in styles.css).
  document.documentElement.style.setProperty('--toast', `${t ? el.offsetHeight + 12 : 0}px`);
}
function hide() {
  const next = under;
  under = null;
  show(next);
}

/** Takes every message away, with what its button would have done. */
export function clearToasts() {
  under = null;
  show(null);
}

export const actions = {
  toastact() {
    const act = shown && shown.action;
    hide();
    if (act) act();
  },
};
