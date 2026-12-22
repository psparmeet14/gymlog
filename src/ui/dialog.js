// @ts-check
/* Dialog: pick or create an exercise. */
import { S, commit } from '../store.js';
import { $, esc, render } from './common.js';
import { MUSCLES, TYPE_LABEL, exOptions } from './log.js';

export const dlg = $('#dlg');
/** @type {(name: string) => void} */
let dlgDone = null;
/**
 * Opens the dialog; `done` gets the chosen or new exercise's name when the person presses OK.
 * @param {string} title @param {string} extra  more HTML at the bottom @param {(name: string) => void} done
 */
export function pickExercise(title, extra, done) {
  dlgDone = done;
  dlg.innerHTML = `<h2>${esc(title)}</h2>
    <label class="f">Exercise<select id="dx"><option value="">New exercise…</option>${exOptions()}</select></label>
    <div id="dnew"><label class="f">Name<input type="text" id="dn" autocomplete="off"></label>
      <div class="row"><label class="f">Muscle<select id="dm">${MUSCLES.map(m => `<option>${m}</option>`).join('')}</select></label>
      <label class="f">Logged as<select id="dt">${Object.entries(TYPE_LABEL)
        .map(([k, v]) => `<option value="${k}"${k === 'kg' ? ' selected' : ''}>${v}</option>`)
        .join('')}</select></label></div></div>
    <div class="row"><button class="btn" data-act="dcancel">Cancel</button><button class="primary" data-act="dok" style="height:44px">OK</button></div>${extra || ''}`;
  $('#dx').onchange = e => {
    $('#dnew').hidden = !!e.target.value;
  };
  dlg.showModal();
}
function dialogResult() {
  let name = $('#dx').value;
  if (!name) {
    name = $('#dn').value.trim();
    if (!name) return null;
    if (!S.exercises[name]) S.exercises[name] = { muscle: $('#dm').value, type: $('#dt').value };
  }
  return name;
}

export const actions = {
  dcancel() {
    dlg.close();
  },
  dok() {
    const name = dialogResult();
    if (!name) return;
    dlgDone(name);
    commit();
    dlg.close();
    render();
  },
};
