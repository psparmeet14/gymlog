// @ts-check
/* Plan: the workouts, the plan check, exercises, settings and the backup card. */
import { planItem as P, SET_TARGET } from '../core/defaults.js';
import { MUSCLES } from '../core/data.js';
import { doneCount } from '../core/progression.js';
import { plannedSets, setCount } from '../core/analysis.js';
import { renameWorkout, workoutNameProblem, moveItem } from '../core/edit.js';
import { S, setState, save, commit } from '../store.js';
import { $, esc, plural, ui, view, render } from './common.js';
import { exOptions } from './log.js';
import { pickExercise } from './dialog.js';
import { backupCard } from './backup.js';
/** @import { PlanItem, Workout } from '../core/data.js' */

/** @param {PlanItem} it @param {number} k */
const setsRow = (it, k) =>
  `<div class="pl" data-k="${k}"><button class="exname" data-act="editex" data-ex="${esc(it.ex)}">${esc(it.ex)}</button>${['sets', 'min', 'max'].map(f => `<input type="text" inputmode="numeric" data-chg="plan" data-f="${f}" value="${esc(it[f])}" aria-label="${f}">`).join('')}<button class="icon" data-act="rmitem" aria-label="Remove">×</button></div>`;
/** @param {PlanItem} it @param {number} k @param {number} n */
const moveRow = (it, k, n) =>
  `<div class="mv" data-k="${k}"><span>${esc(it.ex)}</span><button class="btn" data-act="moveitem" data-by="-1" aria-label="Move ${esc(it.ex)} up"${k ? '' : ' disabled'}>↑</button><button class="btn" data-act="moveitem" data-by="1" aria-label="Move ${esc(it.ex)} down"${k < n - 1 ? '' : ' disabled'}>↓</button></div>`;
/** @param {Workout} p @param {number} pi */
function workoutCard(p, pi) {
  const moving = ui.reorder === pi;
  return `<section class="card" data-p="${pi}"><div class="between mid"><h2>${esc(p.name)}</h2><div class="links"><button class="link tall" data-act="renameworkout">Rename</button><button class="link tall danger" data-act="rmworkout">Remove</button></div></div>
      ${
        moving
          ? p.items.map((it, k) => moveRow(it, k, p.items.length)).join('')
          : `<div class="pl"><span></span><span class="hd">sets</span><span class="hd">from</span><span class="hd">to</span><span></span></div>
      ${p.items.map(setsRow).join('')}`
      }
      <div class="between mid">${moving ? '<span></span>' : '<button class="link tall" data-act="additem">+ Add exercise</button>'}${p.items.length > 1 || moving ? `<button class="link tall" data-act="reorder">${moving ? 'Done' : 'Change order'}</button>` : ''}</div></section>`;
}
/** Weekly sets per muscle for a plan at the sessions a week in Settings. @param {Workout[]} plan @param {typeof S.exercises} exercises */
export function checkTable(plan, exercises) {
  const sets = plannedSets(plan, exercises, S.settings.target);
  return `<div class="chk hd"><span></span><span>main muscle</span><span>with helpers</span><span></span></div>
    ${MUSCLES.filter(m => m !== 'Other' || sets[m])
      .map(m => {
        const { direct, total } = sets[m] || { direct: 0, total: 0 };
        return `<div class="chk"><span>${esc(m)}</span><span class="ink2">${setCount(direct)}</span><b>${setCount(total)}</b><span>${+setCount(total) < SET_TARGET ? `<span class="low">under ${SET_TARGET}</span>` : ''}</span></div>`;
      })
      .join('')}`;
}
/** @param {number} n */
export const perWeek = n => `${esc(n)} ${n === 1 ? 'session' : 'sessions'} a week`;
function planCheck() {
  return `<section class="card" id="plancheck"><h3>Plan check</h3>
    <p class="small ink2">Hard sets a week for each muscle at ${perWeek(S.settings.target)}, the number in Settings below.</p>
    ${checkTable(S.plan, S.exercises)}
    <details class="why"><summary>How is this counted?</summary><p>Each muscle's sets in all your workouts, times sessions a week, divided by the number of workouts. "With helpers" adds half a set when a muscle helps in an exercise, like triceps in a bench press. About ${SET_TARGET} or more sets a week is a good aim for a muscle you want to grow. Fewer still helps, only more slowly. To raise a number, add sets above or train more often.</p></details></section>`;
}
/** What each progression setting does, in one or two sentences. @type {Record<import('../core/data.js').AddWeight, string>} */
const ADD_WEIGHT = {
  all: 'Add a rep at a time. When every set reaches the top of its range, the weight goes up a step and you start again from the bottom.',
  first:
    'When your first set reaches the top, Today offers the next weight for your other sets, and next time you start with it. If your first set there falls below the range, you go back a step until two sets reach the top.',
};
export function renderPlan() {
  view.innerHTML = `<h1>Plan</h1><p class="sub">${plural(S.plan.length, 'workout')}, in rotation. Keep the exercises fixed for 12 weeks.</p>
  ${S.plan.map(workoutCard).join('')}
  <button class="ghost" data-act="addworkout">+ Add workout</button>
  <button class="ghost" data-act="templates">Start from a template</button>
  ${planCheck()}
  <section class="card"><h3>Exercises</h3><p class="small ink2">Tap an exercise in a workout to rename it or change its muscles, or choose any other here.</p>
    <label class="f" style="margin-top:8px">Edit an exercise<select data-chg="editex"><option value="">Choose…</option>${exOptions()}</select></label></section>
  <section class="card"><h3>Settings</h3><div class="row">
    <label class="f">Bar (kg)<input type="text" inputmode="decimal" data-chg="setting" data-f="bar" value="${esc(S.settings.bar)}"></label>
    <label class="f">Sessions / week<input type="text" inputmode="numeric" data-chg="setting" data-f="target" value="${esc(S.settings.target)}"></label>
    <label class="f">Protein (g)<input type="text" inputmode="numeric" data-chg="setting" data-f="protein" value="${esc(S.settings.protein)}"></label></div>
    <label class="f" style="margin-top:12px">Add weight when<select data-chg="addweight"><option value="all">Every set reaches the top of the range</option><option value="first"${S.settings.addWeight === 'first' ? ' selected' : ''}>The first set reaches the top</option></select></label>
    <p class="small ink2" style="margin-top:6px">${ADD_WEIGHT[S.settings.addWeight]}</p></section>
  ${backupCard()}`;
}
/** Today's workout is made again from the changed plan, unless it is under way. */
const refreshDraft = () => {
  if (S.draft && !doneCount(S.draft)) S.draft = null;
};
/** @param {HTMLElement} b */
const workoutOf = b => +(/** @type {HTMLElement} */ (b.closest('[data-p]')).dataset.p);
/** @param {HTMLElement} b */
const itemOf = b => +(/** @type {HTMLElement} */ (b.closest('[data-k]')).dataset.k);

export const actions = {
  additem(b) {
    const pi = workoutOf(b);
    pickExercise('Add to ' + S.plan[pi].name, '', name => S.plan[pi].items.push(P(name, 3, 8, 12)));
  },
  rmitem(b) {
    S.plan[workoutOf(b)].items.splice(itemOf(b), 1);
    refreshDraft();
    save();
    render();
  },
  reorder(b) {
    const pi = workoutOf(b);
    ui.reorder = ui.reorder === pi ? null : pi;
    render();
  },
  moveitem(b) {
    const pi = workoutOf(b),
      k = itemOf(b),
      by = +b.dataset.by;
    S.plan[pi].items = moveItem(S.plan[pi].items, k, by);
    refreshDraft();
    save();
    render();
    // Stay on the exercise that moved; at either end its other button is the one that still works.
    const row = $(`[data-p="${pi}"] [data-k="${k + by}"]`);
    ($(`[data-by="${by}"]:enabled`, row) || $('button:enabled', row)).focus();
  },
  addworkout() {
    const n = prompt('Workout name');
    if (n && n.trim()) {
      S.plan.push({ name: n.trim(), items: [] });
      save();
      render();
    }
  },
  renameworkout(b) {
    const pi = workoutOf(b),
      n = prompt('New name. Past sessions of this workout get it too.', S.plan[pi].name);
    if (n === null) return;
    const problem = workoutNameProblem(S.plan, pi, n);
    if (problem) {
      alert(problem);
      return;
    }
    setState(renameWorkout(S, pi, n.trim()));
    commit();
    render();
  },
  rmworkout(b) {
    const pi = workoutOf(b);
    if (confirm(`Remove ${S.plan[pi].name} from the plan?`)) {
      S.plan.splice(pi, 1);
      ui.reorder = null;
      refreshDraft();
      save();
      render();
    }
  },
};
export const changes = {
  plan(el) {
    const it = S.plan[workoutOf(el)].items[itemOf(el)],
      v = parseInt(el.value, 10);
    if (v > 0) {
      it[el.dataset.f] = v;
      if (it.min > it.max) it.max = it.min;
      refreshDraft();
      save();
    }
    render();
  },
  addweight(el) {
    S.settings.addWeight = el.value;
    refreshDraft();
    commit();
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
