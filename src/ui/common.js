// @ts-check
/* Shared by every screen: page helpers, view state and the one render() entry point. */
import { pad, iso, formatDay } from '../core/dates.js';
import { thisYear } from '../clock.js';

/** @type {(s: string, el?: ParentNode) => any} */
export const $ = (s, el = document) => el.querySelector(s);
/** Text made safe to put in HTML. @param {any} s */
export const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** @param {string} s @param {boolean} [year] */
export const fmtDate = (s, year) => formatDay(s, thisYear(), year);
/** @param {number} n @param {string} word */
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** @param {string} t */
export const capitalize = t => t.charAt(0).toUpperCase() + t.slice(1);
/** A time as "3 Nov, 14:05". @param {number} ms */
export const fmtStamp = ms => {
  const d = new Date(ms);
  return `${fmtDate(iso(d))}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** <option>s from values and their labels. `empty` labels the choice for "nothing chosen yet". @param {Record<string, string>} labels @param {string|null} chosen @param {string} [empty] */
export const options = (labels, chosen, empty) =>
  (empty ? `<option value="">${empty}</option>` : '') +
  Object.entries(labels)
    .map(([v, label]) => `<option value="${v}"${v === chosen ? ' selected' : ''}>${label}</option>`)
    .join('');
/** Saves text as a file on the device. @param {string} name @param {string} text */
export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Hands a file to the phone's share sheet where there is one, else downloads it. False when the person cancelled. @param {string} name @param {string} text @param {string} [type] */
export async function saveFile(name, text, type = 'application/json') {
  try {
    const file = new File([text], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file] });
      return true;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return false;
  }
  download(name, text, type);
  return true;
}
export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () =>
  /** @type {any} */ (navigator).standalone === true ||
  (window.matchMedia && matchMedia('(display-mode: standalone)').matches);

/** What the screens show: tab, chart range, open chart and session, how many sessions are listed, the message after finishing a workout, and which workout of the plan is being reordered. */
export const ui = {
  tab: 'today',
  range: '1Y',
  detail: null,
  shown: 30,
  open: null,
  flash: null,
  flashBackup: false,
  /** @type {number|null} */
  reorder: null,
};
export const view = $('#view');
export const innerW = () => Math.min(560, document.documentElement.clientWidth) - 24 - 26; // main padding + card padding/border

let renderView = () => {};
/** Draws the current screen. */
export const render = () => renderView();
/** Called once at startup with the function that draws the screens. @param {() => void} fn */
export const setRender = fn => {
  renderView = fn;
};
