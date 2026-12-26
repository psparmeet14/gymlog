// @ts-check
/* Toast: a short message with an optional action, e.g. Undo. */
import { $, esc } from './common.js';

/** @type {any} */
let toastTimer = null;
/** @type {(() => void) | null} */
let toastAction = null;
/**
 * @param {string} text
 * @param {string} [label]  action button
 * @param {() => void} [action]
 * @param {number} [ms]  how long it stays with an action (0: until tapped or replaced); 4 s without one
 */
export function toast(text, label, action, ms = 8000) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${label ? `<button data-act="toastact">${esc(label)}</button>` : ''}`;
  el.hidden = false;
  toastAction = action || null;
  clearTimeout(toastTimer);
  toastTimer = label && ms === 0 ? null : setTimeout(hideToast, label ? ms : 4000);
}
function hideToast() {
  $('#toast').hidden = true;
  toastAction = null;
}

export const actions = {
  toastact() {
    const a = toastAction;
    hideToast();
    if (a) a();
  },
};
