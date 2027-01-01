// @ts-check
/* Today: the workout in progress. */
import { num } from '../core/numbers.js';
import { fmtSets } from '../core/strength.js';
import { dayDiff } from '../core/dates.js';
import { doneCount, easeDraft, fullDraft, warmup } from '../core/progression.js';
import { tickSet } from '../core/rest.js';
import * as store from '../store.js';
import { S, save, commit, wantsBackupReminder } from '../store.js';
import { today, now } from '../clock.js';
import { $, esc, fmtDate, ui, view, render } from './common.js';
import {
  UNIT,
  idx,
  exInfo,
  lastDate,
  bestSet,
  series,
  fmtLoad,
  mkItem,
  nextPlan,
  stepOffer,
  makeDraft,
  getDraft,
  insights,
} from './log.js';
import { dlg, pickExercise } from './dialog.js';
import { backupLine } from './backup.js';
import { isSynced, haveLog } from './sync.js';
import { adviceHtml } from './advice.js';
import { toast } from './toast.js';
import { dockHtml, refreshTimer } from './timer.js';
import { primeSound } from './sound.js';
/** @import { LoggedSet } from '../core/data.js' */

/** @param {'w'|'r'} f @param {number|null} v @param {string} ph */
function stepper(f, v, ph) {
  return `<div class="stp"><button data-act="step" data-f="${f}" data-d="-1" aria-label="Less">−</button><input data-inp="${f}" inputmode="decimal" value="${v == null ? '' : esc(v)}" placeholder="${ph}" aria-label="${ph}"><button data-act="step" data-f="${f}" data-d="1" aria-label="More">+</button></div>`;
}
/** "Use the next weight for the other sets", when the first set earned it. @param {import('../core/data.js').DraftItem} it */
function offerHtml(it) {
  const w = stepOffer(it);
  if (w === null) return '';
  const type = exInfo(it.ex).type,
    unit = type === 'bw' ? 'kg added' : UNIT[type],
    left = it.sets.filter(s => !s.done).length;
  return `<div class="offer"><span><b>Top of the range.</b> Go up to ${esc(w)} ${unit} for ${left === 1 ? 'the last set' : `the other ${left} sets`}?</span><button class="btn" data-act="stepup">Use ${esc(w)}</button></div>`;
}
/** Lighter sets to do before the first exercise, from today's weight. @param {import('../core/data.js').DraftItem} it */
function warmupHtml(it) {
  const info = exInfo(it.ex),
    sets = it.sets.length ? warmup(info, it.sets[0].w, S.settings.bar) : null;
  if (!sets) return '';
  const bar = info.type === 'barbell',
    load = (w, i) => (bar && !w ? 'empty bar' : `${esc(w)}${i && sets[0][0] ? '' : ` ${UNIT[info.type]}`}`),
    how = sets.length > 1 ? ` That's 50% and 70%${bar ? ', bar included' : " of today's weight"}.` : '';
  return `<b>Warm-up:</b> ${sets.map(([w, r], i) => `${load(w, i)}\u00a0×\u00a0${r}`).join(', then ')}.${how} Not logged.`;
}
/** @param {import('../core/data.js').DraftItem} it @param {number} i */
function itemHtml(it, i) {
  const info = exInfo(it.ex),
    h = idx().byEx[it.ex] || [],
    last = h[h.length - 1],
    t = info.type === 'time';
  return `<section class="card ex" data-i="${i}">
    <div class="exh"><h2>${esc(it.ex)}</h2><button class="icon" data-act="exmenu" aria-label="Change exercise">⋯</button></div>
    <p class="hint">${last ? `Last ${fmtDate(last.date)}: ${esc(fmtSets(info, last.sets))}` : 'Not logged before'}${UNIT[info.type] ? ` · ${UNIT[info.type]}` : ''}</p>
    <p class="goal">${it.full ? `Easier: same weight, half the ${t ? 'time' : 'reps'}.` : `${esc(it.note || '')} ${esc(it.min)}–${esc(it.max)} ${t ? 'seconds' : 'reps'}.`}</p>
    ${i || S.draft.editId ? '' : `<p class="hint warmup" id="warmup">${warmupHtml(it)}</p>`}
    ${it.sets.map((s, j) => `<div class="set${s.done ? ' done' : ''}" data-s="${j}"><span class="n">${j + 1}</span>${t ? '' : stepper('w', s.w, 'kg') + '<span class="x">×</span>'}${stepper('r', s.r, t ? 'sec' : 'reps')}<button class="check" data-act="done" aria-label="Set ${j + 1} done" aria-pressed="${s.done}">✓</button></div>`).join('')}
    <div data-offer aria-live="polite">${offerHtml(it)}</div>
    <div class="between"><button class="link" data-act="addset">+ Add set</button>${it.sets.length > 1 ? '<button class="link muted" data-act="rmset">Remove last set</button>' : ''}</div>
  </section>`;
}
export function renderToday() {
  const d = getDraft(),
    last = lastDate(),
    gap = last ? dayDiff(last, today()) : null;
  let h = `<h1>${d && d.editId ? 'Edit session' : 'Today'}</h1><p class="sub">${last ? `Last session ${fmtDate(last)}${gap === 0 ? ', today' : gap === 1 ? ', yesterday' : `, ${gap} days ago`}` : 'No sessions yet'}</p>`;
  if (ui.flash)
    h += `<section class="card flash"><b>Saved.</b> ${esc(ui.flash)}${ui.flashBackup ? `<div class="remind"><span class="small ink2">${esc(backupLine())}.</span><button class="btn" data-act="export">Back up now</button></div>` : ''}</section>`;
  if (!d || !d.editId) {
    const x = insights()[0];
    h += `<section class="card next">${adviceHtml(x, x.action !== 'workout')}${last ? '' : haveLog()}</section>`; // today's workout is already here
  }
  if (!d) {
    view.innerHTML = h + '<p class="empty">Add a workout in Plan to get started.</p>';
    return;
  }
  const names = S.plan.map(p => p.name);
  if (!names.includes(d.name)) names.unshift(d.name);
  h += `<div class="row"><select data-chg="workout" aria-label="Workout">${names.map(n => `<option${n === d.name ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select><input type="date" data-chg="date" value="${esc(d.date)}" max="${today()}" aria-label="Date"></div>`;
  if (!d.editId)
    h += `<label class="toggle roomy"><input type="checkbox" role="switch" data-chg="easier"${d.easy ? ' checked' : ''}><span>Easier workout<small>2 sets of each, same weight, half the reps</small></span></label>`;
  else if (d.easy) h += '<p class="small ink2">Logged as an easier workout.</p>';
  h += d.items.map(itemHtml).join('');
  h += `<button class="ghost" data-act="addex">+ Add exercise</button>
    <p class="center"><button class="link tall danger" data-act="discard">${d.editId ? 'Cancel edit' : 'Discard workout'}</button></p>
    ${dockHtml(d)}`;
  view.innerHTML = h;
}

/** The exercise card and set row a control is in. @param {Element} el */
const where = el => {
  const c = /** @type {HTMLElement} */ (el.closest('[data-i]')),
    s = /** @type {HTMLElement} */ (el.closest('[data-s]'));
  return { i: c ? +c.dataset.i : -1, s: s ? +s.dataset.s : -1, card: c, row: s };
};
/** Shows or hides the offer after a set changed. @param {Element} el */
const refreshOffer = el => {
  const { i, card } = where(el);
  $('[data-offer]', card).innerHTML = offerHtml(S.draft.items[i]);
};
/** Scrolls just enough that the set with this control isn't under the bar at the bottom. @param {Element} el @param {boolean} [gently] */
export function keepInView(el, gently) {
  const smooth = gently && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.closest('.set').scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
}
/** Puts back the workout that was there before, when Undo is tapped. @param {string} text */
function offerUndo(text) {
  const before = S.draft;
  toast(text, 'Undo', () => {
    S.draft = before;
    save();
    render();
  });
}
/** @param {Element} el @param {'w'|'r'} f @param {number|null} val */
function setField(el, f, val) {
  const { i, s, card } = where(el),
    it = S.draft.items[i],
    st = it.sets[s];
  st[f] = val;
  if (f === 'w')
    for (let j = s + 1; j < it.sets.length; j++)
      if (!it.sets[j].done) {
        // straight sets: later sets follow
        it.sets[j].w = val;
        const inp = $(`[data-s="${j}"] [data-inp="w"]`, card);
        if (inp) inp.value = val == null ? '' : val;
      }
  save();
  refreshOffer(el);
  if ($('#warmup', card)) $('#warmup', card).innerHTML = warmupHtml(it);
}
/** Typing in a weight or reps box. @param {HTMLInputElement} el */
export function input(el) {
  const v = parseFloat(el.value.replace(',', '.'));
  setField(el, /** @type {'w'|'r'} */ (el.dataset.inp), isFinite(v) && v >= 0 ? num(v) : null);
}

export const actions = {
  step(b) {
    const { i, s, row } = where(b),
      it = S.draft.items[i],
      info = exInfo(it.ex),
      f = b.dataset.f;
    const inc = f === 'w' ? info.inc || 1 : info.type === 'time' ? 5 : 1;
    const v = Math.max(0, num((it.sets[s][f] || 0) + +b.dataset.d * inc));
    $(`[data-inp="${f}"]`, row).value = v;
    setField(b, f, v);
    keepInView(b);
  },
  done(b) {
    const { i, s, row } = where(b),
      st = S.draft.items[i].sets[s];
    if (!st.done && (st.w == null || !(st.r > 0))) {
      toast('Enter the weight and reps first.');
      return;
    }
    st.done = !st.done;
    tickSet(S.draft, i, s, now());
    if (st.done && S.settings.sound) primeSound();
    save();
    row.classList.toggle('done', st.done);
    b.setAttribute('aria-pressed', st.done);
    refreshOffer(b);
    refreshTimer();
    // The timer makes the bar taller: keep the next set clear of it.
    const next = row.nextElementSibling;
    keepInView(next.matches('.set') ? next : row, true);
  },
  /** Takes the offer: the sets left get the next weight, at the bottom of the range. */
  stepup(b) {
    const it = S.draft.items[where(b).i],
      w = stepOffer(it);
    for (const s of it.sets)
      if (!s.done) {
        s.w = w;
        s.r = it.min;
      }
    save();
    render();
  },
  addset(b) {
    const it = S.draft.items[where(b).i],
      l = it.sets[it.sets.length - 1];
    it.sets.push({ w: l ? l.w : null, r: l ? l.r : it.min, done: false });
    save();
    render();
  },
  rmset(b) {
    S.draft.items[where(b).i].sets.pop();
    save();
    render();
  },
  exmenu(b) {
    const i = where(b).i;
    pickExercise(
      'Swap exercise',
      '<button class="link danger" data-act="rmex" style="margin-top:10px">Remove from today</button>',
      name => {
        const old = S.draft.items[i];
        S.draft.items[i] = mkItem({ ex: name, sets: old.sets.length, min: old.min, max: old.max });
      },
    );
    dlg.dataset.i = i;
  },
  rmex() {
    S.draft.items.splice(+dlg.dataset.i, 1);
    save();
    dlg.close();
    render();
  },
  addex() {
    pickExercise('Add exercise', '', name => S.draft.items.push(mkItem({ ex: name, sets: 3, min: 8, max: 12 })));
  },
  finish() {
    const d = S.draft,
      entries = d.items
        .map(it => ({
          ex: it.ex,
          sets: it.sets.filter(s => s.done).map(s => /** @type {LoggedSet} */ ([num(s.w || 0), num(s.r)])),
        }))
        .filter(e => e.sets.length);
    if (!entries.length) {
      toast('Tick at least one set first.');
      return;
    }
    const prs = [];
    for (const e of d.easy ? [] : entries) {
      const info = exInfo(e.ex),
        prev = series(e.ex).filter(p => !d.editId || p.date < d.date),
        b = bestSet(info, e.sets);
      if (b && prev.length && b.v > Math.max(...prev.map(p => p.v))) prs.push(`${e.ex} ${fmtLoad(info, b.w, b.r)}`);
    }
    const sess = { id: d.editId || 's' + now(), date: d.date, name: d.name, entries, ...(d.easy && { easy: true }) };
    S.sessions = S.sessions.filter(s => s.id !== sess.id).concat(sess);
    S.draft = null;
    commit();
    const n = entries.reduce((a, e) => a + e.sets.length, 0);
    ui.flash =
      `${n} sets on ${fmtDate(sess.date)}.` +
      (d.easy ? ' An easier workout, so your targets stay where they were.' : '') +
      (prs.length ? ` Best ever: ${prs.join('; ')}.` : '') +
      (S.plan.length ? ` Next up: ${S.plan[nextPlan()].name}.` : '');
    ui.flashBackup = !isSynced() && wantsBackupReminder();
    if (ui.flashBackup) store.markReminded();
    render();
    window.scrollTo(0, 0);
  },
  discard() {
    if (S.draft.editId) offerUndo('Edit cancelled');
    else if (doneCount(S.draft)) offerUndo('Workout discarded');
    S.draft = null;
    save();
    render();
    window.scrollTo(0, 0);
  },
};
export const changes = {
  workout(el) {
    const pi = S.plan.findIndex(p => p.name === el.value);
    if (pi < 0) return;
    if (doneCount(S.draft)) offerUndo(`Switched to ${el.value}. The ticked sets are gone.`);
    const date = S.draft.date,
      dateSet = S.draft.dateSet;
    S.draft = makeDraft(pi, !!S.draft.easy);
    S.draft.date = date;
    S.draft.dateSet = dateSet;
    save();
    render();
  },
  easier(el) {
    S.draft = el.checked ? easeDraft(S.draft) : fullDraft(S.draft);
    save();
    render();
  },
  date(el) {
    if (el.value) {
      S.draft.date = el.value;
      S.draft.dateSet = el.value !== today();
      save();
      refreshTimer(); // only a workout done today is timed
    }
  },
};
