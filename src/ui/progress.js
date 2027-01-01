// @ts-check
/* Progress: what to do next, consistency, strength, hard sets and body. */
import { addDays, toDate, MON } from '../core/dates.js';
import { num, clamp } from '../core/numbers.js';
import { fmtVal, valLabel } from '../core/strength.js';
import { trend, setCount } from '../core/analysis.js';
import { GOAL_LABEL, WEIGH_INS, paceAdvice, shown, waistToHeight } from '../core/goals.js';
import { S, save } from '../store.js';
import { today } from '../clock.js';
import { $, esc, fmtDate, options, ui, view, innerW, render } from './common.js';
import {
  idx,
  exInfo,
  series,
  fmtLoad,
  weekCounts,
  attendance,
  volume,
  bodyStats,
  weeklyWeight,
  insights,
  exOptions,
} from './log.js';
import { adviceHtml } from './advice.js';
import { lineChart, weeksChart } from './charts.js';
import { bodyVersions } from './versions.js';
/** @import { BodyEntry } from '../core/data.js' */

function rangeFrom() {
  const t = today();
  return ui.range === '3M' ? addDays(t, -91) : ui.range === '1Y' ? addDays(t, -365) : null;
}
/** @param {string} name @param {string|null} from */
function liftRow(name, from) {
  const info = exInfo(name),
    all = series(name),
    pts = from ? all.filter(p => p.date >= from) : all;
  if (!all.length)
    return `<div class="lift"><div class="meta"><div class="name">${esc(name)}</div><div class="small muted">Not logged yet</div></div></div>`;
  const cur = all[all.length - 1],
    sure = all.filter(p => !p.est),
    best = (sure.length ? sure : all).reduce((a, p) => (p.v > a.v ? p : a)),
    tr = trend(all);
  const chip =
    tr == null
      ? ''
      : Math.abs(tr) < 1.5
        ? '<span class="chip flat">▬ flat</span>'
        : tr > 0
          ? `<span class="chip up">▲ ${tr.toFixed(0)}%</span>`
          : `<span class="chip down">▼ ${Math.abs(tr).toFixed(0)}%</span>`;
  return `<button class="lift" data-act="detail" data-ex="${esc(name)}"><div class="meta"><div class="name">${esc(name)}</div>
    <div class="small ink2">${esc(fmtLoad(info, cur.w, cur.r))} · ${fmtDate(cur.date)}</div>
    <div class="small muted">Best ${esc(fmtVal(info, best.v))}, ${MON[toDate(best.date).getMonth()]} ${toDate(best.date).getFullYear()}</div></div>
    ${lineChart(pts, { w: 84, h: 38, from: from || all[0].date, to: today(), label: name + ' trend' })}
    <div class="val">${esc(fmtVal(info, cur.v))}<span class="lbl">${valLabel(info)}</span>${chip}</div></button>`;
}
/** @param {string} name @param {string|null} from */
function detailHtml(name, from) {
  const info = exInfo(name),
    all = series(name),
    pts = from ? all.filter(p => p.date >= from) : all;
  return `<div class="between" style="margin-top:12px"><b>${esc(name)}</b><span class="small muted">${valLabel(info)}</span></div>
    <p class="tip" id="tip">${pts.length ? 'Drag across the chart to read a session.' : ''}</p>
    ${lineChart(pts, { w: innerW(), h: 150, detail: true, from: from || (all[0] ? all[0].date : today()), to: today(), fmt: v => (info.type === 'plates' ? v.toFixed(1) : Math.round(v)), label: name })}`;
}
/** The week's average weight, its change and whether that suits the goal. Empty without enough weigh-ins. */
function paceHtml() {
  const w = weeklyWeight();
  if (!w) return '';
  const kg = Math.abs(shown(w.change)).toFixed(1),
    change =
      kg === '0.0'
        ? 'no change from'
        : `${w.change < 0 ? 'down' : 'up'} ${kg} kg (${Math.abs(shown(w.pct)).toFixed(1)}%) from`;
  return `<p><b>${shown(w.kg).toFixed(1)} kg</b> on average over the last 7 days, ${change} the 7 days before.</p>
    <p class="small ink2">${esc(paceAdvice(S.settings.goal, w, { ...S.settings, sessions: S.settings.target }))}</p>
    <details class="why"><summary>How is this worked out?</summary><p>This compares your ${w.n} weigh-ins in the last 7 days with your ${w.nBefore} in the 7 days before. It needs at least ${WEIGH_INS} in each. Day-to-day jumps are water and food, not fat, so averages tell you more than one reading.</p></details>`;
}
export function renderProgress() {
  const t = today(),
    from = rangeFrom(),
    W = innerW();
  const wk = weekCounts(12),
    avg4 = attendance().perWeek,
    thisWk = wk[11].n;
  const vol = volume(),
    most = Math.max(1, ...vol.map(r => Math.max(r.week, r.planned))),
    pct = n => clamp((n / most) * 100, 0, 100),
    b = bodyStats(),
    te = /** @type {Partial<BodyEntry>} */ (S.body.find(x => x.date === t) || {});
  const keys = S.settings.key.filter(k => S.exercises[k]);
  const dl = v => (v == null ? '' : `${v > 0 ? '+' : ''}${v} in 4 wks`);
  let h = `<h1>Progress</h1><p class="sub">${idx().dates.length} training days logged</p>
  <section class="card"><h3>Do this next</h3>${insights()
    .map((x, i) => `<div class="todo"><i>${i + 1}</i><div class="grow">${adviceHtml(x, i === 0)}</div></div>`)
    .join('')}</section>

  <section class="card"><h3>Consistency</h3>
    <div class="between"><div><span class="big">${thisWk}</span> <span class="ink2">of ${S.settings.target} this week</span></div><div class="small ink2">${avg4.toFixed(1)} a week, last 4 full weeks</div></div>
    <p class="tip" id="wtip">Tap a bar for that week.</p>${weeksChart(wk, W)}</section>

  <section class="card"><div class="between"><h3>Strength</h3><div class="seg">${['3M', '1Y', 'All'].map(r => `<button data-act="range" data-r="${r}" aria-pressed="${ui.range === r}">${r}</button>`).join('')}</div></div>
    ${keys.map(k => liftRow(k, from)).join('')}
    ${ui.detail ? detailHtml(ui.detail, from) : ''}
    <button class="link tall" data-act="lifts">Choose lifts</button>
    <label class="f">Any other exercise<select data-chg="detail"><option value="">Choose…</option>${exOptions(ui.detail)}</select></label></section>

  <section class="card"><h3>Hard sets a week</h3>
    <div class="vol hd"><span></span><span></span><span>last 7 days</span><span>4-week average</span><span>planned</span></div>
    ${vol
      .map(
        r =>
          `<div class="vol"><span>${r.muscle === 'Hamstrings & glutes' ? 'Hams & glutes' : r.muscle}</span><div class="track"><div class="fill" style="width:${pct(r.week)}%"></div>${r.planned ? `<div class="mark" style="left:${pct(r.planned)}%"></div>` : ''}</div><b>${setCount(r.week)}</b><span class="ink2">${setCount(r.avg)}</span><span class="ink2">${setCount(r.planned)}</span></div>`,
      )
      .join('')}
    <details class="why"><summary>How is this counted?</summary><p>A hard set is any set within 10% of your heaviest weight that day, so warm-ups don't count. Muscles that help in an exercise get half a set. The bar is the last 7 days and the line marks your plan at ${esc(S.settings.target)} sessions a week. The average covers the last 4 full weeks.</p></details></section>

  <section class="card" id="body"><h3>Body</h3>
    ${bodyVersions()}
    <div class="stats"><div><b>${b.weight != null ? esc(b.weight) : '–'}</b><span>kg ${dl(b.dW)}</span></div><div><b>${b.waist != null ? esc(b.waist) : '–'}</b><span>cm waist ${dl(b.dWaist)}</span></div><div><b>${b.protein}/7</b><span>protein days</span></div></div>
    ${
      b.weights.length > 1
        ? lineChart(
            b.weights.map(x => ({ date: x.date, v: x.weight })),
            { w: W, h: 44, from: b.weights[0].date, to: t, label: 'Bodyweight trend' },
          )
        : ''
    }
    <div id="pace">${paceHtml()}</div>
    ${b.waist != null && S.settings.height != null ? `<p class="small ink2 waist">Your waist is ${waistToHeight(b.waist, S.settings.height)} of your height. Under 0.5 is the health target.</p>` : ''}
    <label class="f">Goal<select data-chg="goal">${options(GOAL_LABEL, S.settings.goal, 'Choose…')}</select></label>
    <div class="row" style="margin-top:8px"><label class="f">Weight (kg)<input id="bw" inputmode="decimal" type="text" value="${te.weight != null ? esc(te.weight) : ''}"></label><label class="f">Waist (cm)<input id="bwaist" inputmode="decimal" type="text" value="${te.waist != null ? esc(te.waist) : ''}"></label></div>
    <label class="toggle"><input type="checkbox" id="bprot"${te.protein ? ' checked' : ''}> Hit ${esc(S.settings.protein)} g protein today</label>
    <button class="btn" data-act="savebody" style="width:100%">Save today</button></section>`;
  view.innerHTML = h;
}

export const actions = {
  range(b) {
    ui.range = b.dataset.r;
    render();
  },
  detail(b) {
    ui.detail = ui.detail === b.dataset.ex ? null : b.dataset.ex;
    render();
  },
  savebody() {
    const t = today(),
      saved = S.body.find(x => x.date === t);
    // A box nobody touched keeps what is saved for today: another device may have filled it in since the screen was
    // drawn. With nothing saved for today the boxes count as they are, also when they were drawn yesterday.
    const f = (id, was) => {
      const el = $(id),
        v = parseFloat(el.value.replace(',', '.'));
      if (saved && el.value === el.defaultValue) return was;
      return isFinite(v) && v > 0 ? num(v) : null;
    };
    const hit = $('#bprot');
    /** @type {BodyEntry} */
    const e = {
      date: t,
      weight: f('#bw', saved?.weight),
      waist: f('#bwaist', saved?.waist),
      protein: saved && hit.checked === hit.defaultChecked ? saved.protein : hit.checked,
      updatedAt: 0, // save() puts the time on it
      ...(saved?.versions && { versions: saved.versions }),
    };
    S.body = S.body.filter(x => x.date !== t).concat(e);
    save();
    render();
  },
};
export const changes = {
  goal(el) {
    S.settings.goal = el.value || null;
    save();
    $('#pace').innerHTML = paceHtml(); // only this part, so a weight being typed below stays
  },
  detail(el) {
    ui.detail = el.value || null;
    render();
  },
};
