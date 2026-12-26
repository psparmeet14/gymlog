// @ts-check
/* Dialog: start from a ready-made plan. Shows its workouts and its plan check before anything changes. */
import { TEMPLATES, applyTemplate } from '../core/templates.js';
import { doneCount } from '../core/progression.js';
import * as store from '../store.js';
import { S, setState, commit, snapshotNow } from '../store.js';
import { $, esc, plural, ui, render } from './common.js';
import { exInfo } from './log.js';
import { dlg } from './dialog.js';
import { ask } from './ask.js';
import { checkTable, perWeek } from './plan.js';

/** The template being shown. */
let shown = 0;

function draw() {
  const t = TEMPLATES[shown],
    next = applyTemplate(S, t),
    added = Object.keys(next.exercises).filter(n => !S.exercises[n]);
  dlg.innerHTML = `<h2 tabindex="-1" autofocus>Start from a template</h2>
    <div class="seg wide">${TEMPLATES.map((x, i) => `<button data-act="template" data-n="${i}" aria-pressed="${i === shown}">${esc(x.name)}</button>`).join('')}</div>
    <p class="small ink2 tfits">${esc(t.fits)}</p>
    ${next.plan
      .map(
        p =>
          `<h3>${esc(p.name)}</h3>${p.items.map(it => `<div class="tl"><span>${esc(it.ex)}</span><span class="ink2">${it.sets} × ${it.min}–${it.max}${exInfo(it.ex).type === 'time' ? ' s' : ''}</span></div>`).join('')}`,
      )
      .join('')}
    <h3>Plan check</h3><p class="small ink2">Hard sets a week for each muscle at ${perWeek(S.settings.target)}, the number in Settings.</p>
    ${checkTable(next.plan, next.exercises)}
    ${added.length ? `<p class="small ink2 tfits">Adds to your exercises: ${esc(added.join(', '))}.</p>` : ''}
    <div class="stick"><p class="small ink2">This replaces your plan. Your sessions and settings stay.</p>
    <div class="row"><button class="btn" data-act="dcancel">Cancel</button><button class="primary" data-act="usetemplate" style="height:44px">Use this plan</button></div></div>`;
}

export const actions = {
  templates() {
    shown = 0;
    draw();
    dlg.showModal();
  },
  template(b) {
    shown = +b.dataset.n;
    draw();
    dlg.scrollTop = 0;
    $(`[data-n="${shown}"]`, dlg).focus();
  },
  /** Asks, keeps a copy, then replaces the plan. */
  async usetemplate() {
    const t = TEMPLATES[shown];
    const copy =
      store.snapsOk === false
        ? "This browser can't keep earlier versions, so export a backup first if you may want your current plan back."
        : 'A copy of everything as it is now is kept first, under Backup → Earlier versions.';
    const going = S.draft && doneCount(S.draft) ? ' The workout you have in progress stays.' : '';
    const yes = await ask({
      title: `Replace your plan (${plural(S.plan.length, 'workout')}) with ${t.name}?`,
      text: copy + going,
      ok: 'Replace plan',
    });
    if (!yes) return;
    await snapshotNow('Before a new plan');
    setState(applyTemplate(S, t));
    commit();
    dlg.close();
    ui.reorder = null;
    render();
    window.scrollTo(0, 0);
  },
};
