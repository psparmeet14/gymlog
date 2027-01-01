// @ts-check
/* Learn: the basics, read from learn.html so that the page and the tab share one copy, and the "Your numbers" calculator. */
import { YOUNG, UNDERWEIGHT, GOAL_LABEL, isSensible, yourNumbers } from '../core/goals.js';
import { list } from '../core/analysis.js';
import { S, save, commit, recovery, onChange } from '../store.js';
import { status } from '../sync.js';
import { $, esc, options, ui, view, render } from './common.js';
import { bodyStats } from './log.js';
import { toast } from './toast.js';
/** @import { Numbers, Person, Result } from '../core/goals.js' */

/** learn.html's content, once loaded. @type {string|null} */
let page = null;
async function load() {
  const res = await fetch('learn.html');
  if (!res.ok) throw new Error(`learn.html: ${res.status}`);
  page = new DOMParser().parseFromString(await res.text(), 'text/html').querySelector('main').innerHTML;
}
export function renderLearn() {
  if (page !== null) {
    view.innerHTML = page;
    $('#numbers').outerHTML = calculator(); // on its own, the page has a link to the app here
    showResult();
    return;
  }
  view.innerHTML = '<h1>The basics</h1><p class="empty">Loading…</p>';
  const here = () => ui.tab === 'learn' && !recovery;
  load().then(
    () => here() && render(),
    () => {
      if (here())
        view.innerHTML = `<h1>The basics</h1><div class="card"><p>This page couldn't be loaded. Check your connection and try again.</p>
          <button class="btn go" data-act="tab" data-tab="learn" style="margin-top:10px">Try again</button></div>`;
    },
  );
}
/** Opens the calculator, for the link on learn.html. */
export async function openCalculator() {
  window.history.replaceState(null, '', location.pathname); // so that a later reload starts on Today
  ui.tab = 'learn';
  await load().catch(() => {}); // the tab says so when it couldn't be loaded
  render();
  const box = $('#numbers');
  if (!box) return;
  box.open = true;
  box.scrollIntoView();
}

const SEX = { female: 'Female', male: 'Male' };
const DAILY = { sit: 'Mostly sitting', feet: 'On your feet', physical: 'Physical work' };
/** Weight and sessions typed here are for the calculator only. They give way when the log or the setting they were filled in from changes. @type {Record<string, { text: string, was: number|null }>} */
const typed = {};
const known = () => ({ weight: bodyStats().weight, sessions: S.settings.target });
onChange(what => {
  if (what === 'cleared') for (const f of Object.keys(typed)) delete typed[f];
});
/** @param {'weight'|'sessions'} f */
const filledIn = f => (typed[f] && typed[f].was === known()[f] ? typed[f].text : (known()[f] ?? ''));
/** @param {string} f @param {string} label @param {any} value @param {string} [mode] */
const box = (f, label, value, mode = 'numeric') =>
  `<label class="f">${label}<input type="text" inputmode="${mode}" autocomplete="off" data-chg="calc" data-f="${f}" value="${esc(value ?? '')}"></label>`;
/** @param {string} f @param {string} label @param {string} opts */
const pick = (f, label, opts) =>
  `<label class="f">${label}<select data-chg="calc" data-f="${f}">${opts}</select></label>`;
function calculator() {
  const s = S.settings;
  return `<details class="card learn" id="numbers"><summary><h2>Your numbers</h2></summary>
    <div class="row">${pick('sex', 'Sex', options(SEX, s.sex, 'Choose…'))}${box('age', 'Age', s.age)}</div>
    <div class="row">${box('height', 'Height (cm)', s.height, 'decimal')}${box('weight', 'Weight (kg)', filledIn('weight'), 'decimal')}</div>
    <div class="row">${box('sessions', 'Sessions / week', filledIn('sessions'))}${pick('daily', 'Daily life', options(DAILY, s.daily))}</div>
    <div class="row">${pick('goal', 'Goal', options(GOAL_LABEL, s.goal, 'Choose…'))}</div>
    <div id="result" aria-live="polite"></div>
    <p class="small ink2">Weight comes from your last entry under Progress, and sessions from Plan. Changing them here changes neither. Your other answers are saved on this device${status().on ? ', in your account' : ''} and in the backups you export.</p></details>`;
}
/** What the form says now. NaN for text that isn't a number. @returns {Person} */
function answers() {
  const v = f => $(`#numbers [data-f="${f}"]`).value.trim(),
    n = f => (v(f) === '' ? null : Number(v(f).replace(',', '.')));
  return {
    sex: v('sex') || null,
    age: n('age'),
    height: n('height'),
    weight: n('weight'),
    sessions: n('sessions'),
    daily: v('daily'),
    goal: v('goal') || null,
  };
}

const NAME = { sex: 'sex', age: 'age', height: 'height', weight: 'weight', sessions: 'sessions a week', goal: 'goal' };
const WRONG = {
  age: 'Enter your age in years, like 35.',
  height: 'Enter your height in cm, like 175.',
  weight: 'Enter your weight in kg, like 75.',
  sessions: 'Enter how many times you train a week, from 0 to 14.',
};
const LOWEST = { male: 'men', female: 'women' };
/** Said when the lowest target leaves little or nothing to lose. @param {Numbers} r */
const lossNote = r =>
  r.loss &&
  ` But you burn about ${about(r.burn)} calories a day, so ${r.loss === 'none' ? 'you will not lose fat on this target.' : 'on this target you will lose very little.'}`;
const TO = { lose: 'to lose fat', maintain: 'to stay at your weight', gain: 'to gain muscle' };
/** @param {number} n  a number of calories, to the nearest 10 */
const about = n => (Math.round(n / 10) * 10).toLocaleString('en');
/** How the targets were worked out. @param {Person} p @param {Numbers} r */
const how = (p, r) => `<details class="why"><summary>How is this worked out?</summary>
    <p>At rest your body burns about ${about(r.rest)} calories a day (the Mifflin-St Jeor formula). Times ${+r.times.toFixed(3)}, for ${esc(p.sessions)} sessions a week and your daily life, that makes about ${about(r.burn)}.${p.goal === 'lose' ? ' Losing fat takes off 20%.' : p.goal === 'gain' ? ' Gaining muscle adds 10%.' : ''}</p>
    <p>Protein is ${r.perKg} g per kg of ${r.proteinWeight === p.weight ? 'body weight' : `${Math.round(r.proteinWeight)} kg, the weight that would give you a BMI of 25, because yours is over 30`}. Fat is 25% of the calories and carbs are the rest. Calories are rounded to 50 and grams to 5.</p></details>`;
/** @param {Person} p @param {Result} r */
function resultHtml(p, r) {
  if (r.kind === 'young') return `<p class="hint-box">${YOUNG}</p>`;
  if (r.kind === 'underweight') return `<p class="hint-box">${UNDERWEIGHT}</p>`;
  if (r.kind === 'wrong') return `<p class="hint-box">${WRONG[r.field]}</p>`;
  if (r.kind === 'missing') return `<p class="small ink2">Still needed: ${list(r.fields.map(f => NAME[f]))}.</p>`;
  return `<p class="small ink2">Each day, ${TO[p.goal]}:</p>
    <div class="stats four"><div><b>${r.calories.toLocaleString('en')}</b><span>calories</span></div><div><b>${r.protein} g</b><span>protein</span></div><div><b>${r.fat} g</b><span>fat</span></div><div><b>${r.carbs} g</b><span>carbs</span></div></div>
    ${r.floored ? `<p class="hint-box">This is the lowest target Gymlog shows for ${LOWEST[p.sex]}.${p.goal === 'lose' ? ` A slower loss is safer.${lossNote(r) || ''}` : ''}</p>` : ''}
    <p class="small">An estimate. Follow it for two weeks, then let your weekly average decide. ${r.noLess ? "If you are off pace, eat 100–200 calories more or walk more, but don't eat less." : 'Change by 100–200 calories if you are off pace.'}</p>
    ${r.protein === S.settings.protein ? `<p class="small ink2" style="margin-top:8px">${r.protein} g is your protein target.</p>` : `<button class="btn go" data-act="useprotein" data-g="${r.protein}">Use this protein target</button>`}
    ${how(p, r)}`;
}
function showResult() {
  const p = answers();
  $('#result').innerHTML = resultHtml(p, yourNumbers(p));
}

export const actions = {
  useprotein(b) {
    const before = S.settings.protein,
      set = g => {
        S.settings.protein = g;
        commit();
        if ($('#result')) showResult();
      };
    set(+b.dataset.g);
    toast(`Protein target set to ${b.dataset.g} g`, 'Undo', () => {
      set(before);
      if (ui.tab !== 'learn') render();
    });
  },
};
export const changes = {
  /** Saves the answer, unless it is a slip, and works the numbers out again. */
  calc(el) {
    const f = el.dataset.f,
      value = answers()[f];
    if (f === 'weight' || f === 'sessions') {
      if (value === null) delete typed[f];
      else typed[f] = { text: el.value, was: known()[f] };
    } else if (typeof value !== 'number' || isSensible(f, value)) {
      S.settings[f] = value;
      save();
    }
    showResult();
  },
};
