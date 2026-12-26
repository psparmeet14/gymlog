// @ts-check
/* "Do this next" items, as shown on Progress and at the top of Today. */
import { $, esc, ui, render } from './common.js';
/** @import { Insight } from '../core/analysis.js' */

const LABEL = { workout: "Start today's workout", weight: 'Log weight', protein: 'Log protein' };

/** Title, what to do, how it was worked out and, when asked for, the button. @param {Insight} x @param {boolean} button */
export const adviceHtml = (x, button) => `<b>${esc(x.t)}</b><div class="small ink2">${esc(x.d)}</div>
    <details class="why"><summary>Why?</summary><p>${esc(x.why)}</p></details>
    ${button && x.action ? `<button class="btn go" data-act="advice" data-do="${x.action}">${LABEL[x.action]}</button>` : ''}`;

export const actions = {
  /** Goes to where the advice can be followed. */
  advice(b) {
    const workout = b.dataset.do === 'workout';
    ui.tab = workout ? 'today' : 'progress';
    ui.flash = null;
    render();
    if (workout) window.scrollTo(0, 0);
    else {
      $('#body').scrollIntoView();
      if (b.dataset.do === 'weight') $('#bw').focus({ preventScroll: true });
    }
  },
};
