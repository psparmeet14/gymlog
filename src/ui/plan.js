// @ts-check
/* Plan: the workouts, settings and the backup card. */
import { planItem as P } from '../core/defaults.js';
import { doneCount } from '../core/progression.js';
import { S, save, commit } from '../store.js';
import { esc, view, render } from './common.js';
import { pickExercise } from './dialog.js';
import { backupCard } from './backup.js';

export function renderPlan() {
  let h = `<h1>Plan</h1><p class="sub">Four days, rotating. Keep the exercises fixed for 12 weeks.</p>`;
  S.plan.forEach((p, pi) => {
    h += `<section class="card" data-p="${pi}"><div class="between"><h2>${esc(p.name)}</h2><button class="link danger" data-act="rmworkout">Remove</button></div>
      <div class="pl"><span></span><span class="hd">sets</span><span class="hd">from</span><span class="hd">to</span><span></span></div>
      ${p.items.map((it, k) => `<div class="pl" data-k="${k}"><span>${esc(it.ex)}</span>${['sets', 'min', 'max'].map(f => `<input type="text" inputmode="numeric" data-chg="plan" data-f="${f}" value="${esc(it[f])}" aria-label="${f}">`).join('')}<button class="icon" data-act="rmitem" aria-label="Remove">×</button></div>`).join('')}
      <button class="link" data-act="additem">+ Add exercise</button></section>`;
  });
  h += `<button class="ghost" data-act="addworkout">+ Add workout</button>
  <section class="card"><h3>Settings</h3><div class="row">
    <label class="f">Bar (kg)<input type="text" inputmode="decimal" data-chg="setting" data-f="bar" value="${esc(S.settings.bar)}"></label>
    <label class="f">Sessions / week<input type="text" inputmode="numeric" data-chg="setting" data-f="target" value="${esc(S.settings.target)}"></label>
    <label class="f">Protein (g)<input type="text" inputmode="numeric" data-chg="setting" data-f="protein" value="${esc(S.settings.protein)}"></label></div></section>
  ${backupCard()}`;
  view.innerHTML = h;
}

export const actions = {
  additem(b) {
    const pi = +b.closest('[data-p]').dataset.p;
    pickExercise('Add to ' + S.plan[pi].name, '', name => S.plan[pi].items.push(P(name, 3, 8, 12)));
  },
  rmitem(b) {
    S.plan[+b.closest('[data-p]').dataset.p].items.splice(+b.closest('[data-k]').dataset.k, 1);
    S.draft = S.draft && doneCount(S.draft) ? S.draft : null;
    save();
    render();
  },
  addworkout() {
    const n = prompt('Workout name');
    if (n && n.trim()) {
      S.plan.push({ name: n.trim(), items: [] });
      save();
      render();
    }
  },
  rmworkout(b) {
    const pi = +b.closest('[data-p]').dataset.p;
    if (confirm(`Remove ${S.plan[pi].name} from the plan?`)) {
      S.plan.splice(pi, 1);
      S.draft = S.draft && doneCount(S.draft) ? S.draft : null;
      save();
      render();
    }
  },
};
export const changes = {
  plan(el) {
    const it = S.plan[+el.closest('[data-p]').dataset.p].items[+el.closest('[data-k]').dataset.k],
      v = parseInt(el.value, 10);
    if (v > 0) {
      it[el.dataset.f] = v;
      if (it.min > it.max) it.max = it.min;
      if (S.draft && !doneCount(S.draft)) S.draft = null;
      save();
    }
    render();
  },
  setting(el) {
    const v = parseFloat(el.value);
    if (v > 0) {
      S.settings[el.dataset.f] = v;
      commit();
    }
    render();
  },
};
