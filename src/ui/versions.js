// @ts-check
/* Two versions: something was changed on two devices and it can't be told which change is newer. Both are kept until the person picks one here. */
import { chooseVersion, chooseParts } from '../core/sync.js';
import { fmtSets } from '../core/strength.js';
import { S, setState, commit } from '../store.js';
import { esc, fmtDate, render } from './common.js';
import { exInfo } from './log.js';
import { toast } from './toast.js';
/** @import { Session, BodyEntry, Settings } from '../core/data.js' */

/** The sets of a session. @param {Session} s */
export const entriesHtml = s =>
  s.entries
    .map(
      e =>
        `<div class="entry"><b>${esc(e.ex)}</b> <span>${esc(fmtSets(exInfo(e.ex), e.sets))}</span>${e.raw ? `<div class="raw">as logged: ${esc(e.raw)}</div>` : ''}</div>`,
    )
    .join('') || '<div class="entry muted">No exercises recorded.</div>';

/** @param {string} body  HTML @param {string} act @param {string} id @param {number} n  which version: -1 is the one in front */
const choice = (body, act, id, n) =>
  `<div class="version"><div class="grow">${body}</div><button class="btn" data-act="${act}" data-id="${esc(id)}" data-n="${n}">Keep this</button></div>`;

/** An open session in History that has more than one version. @param {Session} s */
export const sessionVersions = s =>
  `<div class="hint-box"><p class="small">This session was changed on more than one device, and Gymlog can't tell which change is the newest. Pick the right one. Until then the first counts.</p></div>
  ${[s, ...s.versions]
    .map((v, i) =>
      choice(
        `<div class="small ink2">${fmtDate(v.date)} · ${esc(v.name)}${v.easy ? ' · easier' : ''}</div>${entriesHtml(v)}`,
        'keepsession',
        s.id,
        i - 1,
      ),
    )
    .join('')}`;

/** @param {BodyEntry} b */
const bodyText = b =>
  [
    b.weight !== null && `${esc(b.weight)} kg`,
    b.waist !== null && `${esc(b.waist)} cm waist`,
    b.protein && 'protein target hit',
  ]
    .filter(Boolean)
    .join(', ') || 'Nothing entered';
/** The days on the Body card that have more than one version. */
export const bodyVersions = () =>
  S.body
    .filter(b => b.versions)
    .map(
      b =>
        `<div class="hint-box"><p class="small">${fmtDate(b.date)} was entered on more than one device. Which is right?</p>${[
          b,
          ...b.versions,
        ]
          .map((v, i) => choice(bodyText(v), 'keepbody', b.date, i - 1))
          .join('')}</div>`,
    )
    .join('');

/** @type {Record<keyof Settings, string>} */
const SETTING = {
  bar: 'Bar',
  target: 'Sessions / week',
  protein: 'Protein',
  key: 'Lifts under Strength',
  addWeight: 'When to add weight',
  sound: 'Sound',
  awake: 'Keep the screen on',
  goal: 'Goal',
  sex: 'Sex',
  age: 'Age',
  height: 'Height',
  daily: 'Daily life',
};
const shown = v =>
  v === true ? 'on' : v === false ? 'off' : v === null ? 'not set' : Array.isArray(v) ? v.join(', ') : String(v);
/** On Plan: the plan, settings and exercises that differ between devices. */
export function partsVersions() {
  const { plan, exercises, settings } = S.versions,
    rows = [];
  if (plan)
    rows.push(
      ['Plan', S.plan, plan].map((x, i) => (i ? /** @type {any[]} */ (x).map(w => w.name).join(', ') || 'empty' : x)),
    );
  for (const [k, v] of Object.entries(settings || {})) rows.push([SETTING[k] || k, shown(S.settings[k]), shown(v)]);
  for (const name of Object.keys(exercises || {})) rows.push([`Exercise: ${name}`, 'as here', 'different']);
  if (!rows.length) return '';
  return `<section class="card" id="parts"><h3>Two versions</h3>
    <p class="small ink2">Your devices had different plans or settings. The left column is used now.</p>
    <table class="sources"><thead><tr><th>Used now</th><th>The other</th></tr></thead><tbody>${rows
      .map(
        ([what, here, other]) =>
          `<tr><td><span class="muted">${esc(what)}</span><br>${esc(here)}</td><td><span class="muted">${esc(what)}</span><br>${esc(other)}</td></tr>`,
      )
      .join('')}</tbody></table>
    <div class="row" style="margin-top:10px"><button class="btn" data-act="keepparts">Keep these</button><button class="btn" data-act="keepparts" data-other="1">Use the other</button></div></section>`;
}

/** Keeps one version of a session or a day, with Undo. @param {'sessions'|'body'} kind @param {'id'|'date'} key @param {HTMLElement} b */
function keep(kind, key, b) {
  const { id, n } = b.dataset,
    put = change => {
      /** @type {any} */ (S)[kind] = /** @type {any[]} */ (S[kind]).map(x => (x[key] === id ? change(x) : x));
      commit();
      render();
    };
  const before = /** @type {any[]} */ (S[kind]).find(x => x[key] === id);
  put(x => chooseVersion(x, +n));
  toast('Kept that version.', 'Undo', () => put(() => before));
}
export const actions = {
  keepsession: b => keep('sessions', 'id', b),
  keepbody: b => keep('body', 'date', b),
  keepparts(b) {
    const { plan, exercises, settings, versions } = S,
      draft = S.draft;
    setState(chooseParts(S, !!b.dataset.other));
    commit();
    render();
    toast(b.dataset.other ? 'Using the other version.' : 'Kept these.', 'Undo', () => {
      setState({ ...S, plan, exercises, settings, versions, draft: S.draft || draft });
      commit();
      render();
    });
    window.scrollTo(0, 0);
  },
};
