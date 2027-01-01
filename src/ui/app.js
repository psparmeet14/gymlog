// @ts-check
/* Draws the screens and routes taps, typing and changes to the screen modules. */
import * as store from '../store.js';
import { $, ui, setRender } from './common.js';
import { probe } from './charts.js';
import * as today from './today.js';
import * as progress from './progress.js';
import * as history from './history.js';
import * as plan from './plan.js';
import * as learn from './learn.js';
import * as recovery from './recovery.js';
import * as backup from './backup.js';
import * as dialog from './dialog.js';
import * as exercise from './exercise.js';
import * as templates from './templates.js';
import * as advice from './advice.js';
import * as toast from './toast.js';
import * as ask from './ask.js';
import * as timer from './timer.js';
import * as calendar from './calendar.js';
import * as sync from './sync.js';
import * as versions from './versions.js';

/** @type {Record<string, () => void>} */
const VIEWS = {
  today: today.renderToday,
  progress: progress.renderProgress,
  history: history.renderHistory,
  plan: plan.renderPlan,
  learn: learn.renderLearn,
};
function render() {
  document.body.classList.toggle('recovering', !!store.recovery);
  if (store.recovery) {
    recovery.renderRecovery();
    timer.refreshTimer();
    return;
  }
  VIEWS[ui.tab]();
  for (const b of document.querySelectorAll('#tabs button'))
    (b.toggleAttribute('aria-current', false),
      /** @type {HTMLElement} */ (b).dataset.tab === ui.tab && b.setAttribute('aria-current', 'page'));
  timer.refreshTimer();
}

/** Buttons, by their data-act. Each gets the button that was tapped, and the click. @type {Record<string, (b: HTMLElement, e: MouseEvent) => any>} */
const ACT = {
  tab(b) {
    ui.tab = b.dataset.tab;
    ui.flash = null;
    ui.reorder = null;
    render();
    window.scrollTo(0, 0);
  },
  ...today.actions,
  ...progress.actions,
  ...history.actions,
  ...plan.actions,
  ...learn.actions,
  ...backup.actions,
  ...recovery.actions,
  ...dialog.actions,
  ...exercise.actions,
  ...templates.actions,
  ...advice.actions,
  ...toast.actions,
  ...ask.actions,
  ...timer.actions,
  ...calendar.actions,
  ...sync.actions,
  ...versions.actions,
};
/** Inputs and selects, by their data-chg. @type {Record<string, (el: any) => any>} */
const CHG = {
  ...today.changes,
  ...progress.changes,
  ...plan.changes,
  ...learn.changes,
  ...exercise.changes,
  ...calendar.changes,
};

/** Connects the page's events. Called once. */
export function start() {
  setRender(render);
  document.addEventListener('click', e => {
    const t = /** @type {Element} */ (e.target),
      b = /** @type {HTMLElement} */ (t.closest('[data-act]'));
    if (b && ACT[b.dataset.act]) {
      ACT[b.dataset.act](b, e);
      return;
    }
    const tip = /** @type {HTMLElement} */ (t.closest('[data-tip]'));
    if (tip && $('#wtip')) $('#wtip').textContent = tip.dataset.tip;
  });
  document.addEventListener('change', e => {
    const el = /** @type {HTMLElement} */ (/** @type {Element} */ (e.target).closest('[data-chg]'));
    if (el) CHG[el.dataset.chg](el);
  });
  document.addEventListener('input', e => {
    const el = /** @type {HTMLElement} */ (e.target).closest('[data-inp]');
    if (!el) return;
    today.input(/** @type {HTMLInputElement} */ (el));
  });
  document.addEventListener('focusin', e => {
    const el = /** @type {HTMLInputElement} */ (e.target);
    if (!el.matches('[data-inp]')) return;
    el.select();
    today.keepInView(el);
  });
  document.addEventListener('pointermove', probe);
  document.addEventListener('pointerdown', probe);
  window.addEventListener('resize', () => {
    if (ui.tab === 'progress') render();
    // The keyboard can make the screen shorter: keep the set being typed in above the bar.
    const el = document.activeElement;
    if (el && el.matches('[data-inp]')) today.keepInView(el);
  });
}
