// @ts-check
/* Dialogs for changing an exercise and for choosing the lifts under Strength. */
import { INC } from '../core/defaults.js';
import { doneCount } from '../core/progression.js';
import { exerciseNameProblem, renameExercise, editExercise } from '../core/edit.js';
import { S, setState, commit } from '../store.js';
import { $, esc, ui, render } from './common.js';
import { MUSCLES, TYPE_LABEL, UNIT, idx, exInfo } from './log.js';
import { dlg } from './dialog.js';
/** @import { Exercise } from '../core/data.js' */

/** The exercise being changed. */
let editing = '';

/** Focus starts on the title, so the phone's keyboard stays closed. @param {string} name */
export function openExercise(name) {
  editing = name;
  const info = exInfo(name);
  dlg.innerHTML = `<h2 tabindex="-1" autofocus>Edit exercise</h2>
    <label class="f">Name<input type="text" id="en" autocomplete="off" value="${esc(name)}"></label>
    <div class="row"><label class="f">Main muscle<select id="em">${MUSCLES.map(m => `<option${m === info.muscle ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
      <label class="f">Logged as<select id="et">${Object.entries(TYPE_LABEL)
        .map(([k, v]) => `<option value="${k}"${k === info.type ? ' selected' : ''}>${v}</option>`)
        .join('')}</select></label></div>
    <p class="small ink2" id="etnote" hidden></p>
    <label class="f" id="estep">Weight goes up by (<span id="eunit"></span>)<input type="text" inputmode="decimal" id="ei" value="${esc(info.inc)}"></label>
    <fieldset class="picks"><legend>Also trains (counts as half a set)</legend>${MUSCLES.filter(m => m !== 'Other')
      .map(
        m =>
          `<label class="toggle"><input type="checkbox" name="also" value="${esc(m)}"${info.also.includes(m) ? ' checked' : ''}> ${esc(m)}</label>`,
      )
      .join('')}</fieldset>
    <p class="small warn" id="eerr" role="alert"></p>
    <div class="row"><button class="btn" data-act="dcancel">Cancel</button><button class="primary" data-act="exsave" style="height:44px">Save</button></div>`;
  const type = $('#et', dlg),
    muscle = $('#em', dlg);
  const sync = () => {
    for (const el of dlg.querySelectorAll('[name="also"]')) el.closest('label').hidden = el.value === muscle.value;
    $('#estep', dlg).hidden = type.value === 'time';
    $('#eunit', dlg).textContent = UNIT[type.value];
    const note = $('#etnote', dlg);
    note.hidden = type.value === info.type || !idx().byEx[name];
    note.textContent = `Past sets keep the same numbers and will be read as: ${TYPE_LABEL[type.value]}.`;
  };
  muscle.onchange = sync;
  type.onchange = () => {
    $('#ei', dlg).value = INC[type.value];
    sync();
  };
  sync();
  dlg.showModal();
}

/** Opens the list of lifts to show under Strength. */
function openLifts() {
  const by = {};
  for (const [n, e] of Object.entries(S.exercises)) (by[e.muscle] = by[e.muscle] || []).push(n);
  dlg.innerHTML = `<h2 tabindex="-1" autofocus>Lifts under Strength</h2>${MUSCLES.filter(m => by[m])
    .map(
      m =>
        `<fieldset class="picks one"><legend>${esc(m)}</legend>${by[m]
          .sort()
          .map(
            n =>
              `<label class="toggle"><input type="checkbox" name="lift" value="${esc(n)}"${S.settings.key.includes(n) ? ' checked' : ''}> ${esc(n)}</label>`,
          )
          .join('')}</fieldset>`,
    )
    .join('')}
    <div class="row stick"><button class="btn" data-act="dcancel">Cancel</button><button class="primary" data-act="liftsave" style="height:44px">Save</button></div>`;
  dlg.showModal();
}
/** @param {string} name */
const checked = name => [...dlg.querySelectorAll(`[name="${name}"]:checked`)].map(el => el.value);

export const actions = {
  editex(b) {
    openExercise(b.dataset.ex);
  },
  exsave() {
    const to = $('#en', dlg).value.trim(),
      type = /** @type {Exercise['type']} */ ($('#et', dlg).value),
      inc = Number($('#ei', dlg).value.trim().replace(',', '.') || NaN),
      problem =
        exerciseNameProblem(S, editing, to) ||
        (type !== 'time' && !(inc >= 0 && isFinite(inc)) ? 'Enter how much the weight goes up by, like 2.5.' : null);
    if (problem) {
      $('#eerr', dlg).textContent = problem;
      return;
    }
    const before = exInfo(editing);
    const state = to === editing ? S : renameExercise(S, editing, to);
    setState(editExercise(state, to, { muscle: $('#em', dlg).value, type, inc, also: checked('also') }));
    if (ui.detail === editing) ui.detail = to;
    // Today's targets depend on how it is logged: work them out again, unless the workout is under way.
    const after = exInfo(to);
    if ((before.type !== after.type || before.inc !== after.inc) && S.draft && !doneCount(S.draft)) S.draft = null;
    commit();
    dlg.close();
    render();
  },
  lifts: openLifts,
  liftsave() {
    const on = checked('lift'),
      kept = S.settings.key.filter(n => on.includes(n) || !S.exercises[n]);
    S.settings.key = [...kept, ...on.filter(n => !kept.includes(n))]; // the order they are shown in stays
    commit();
    dlg.close();
    render();
  },
};
export const changes = {
  /** Plan → "Any other exercise". */
  editex(el) {
    if (el.value) openExercise(el.value);
    el.value = '';
  },
};
