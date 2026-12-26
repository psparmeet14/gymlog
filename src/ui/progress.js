// @ts-check
/* Progress: what to do next, consistency, strength, hard sets and body. */
import { addDays, toDate, MON } from '../core/dates.js';
import { num, clamp } from '../core/numbers.js';
import { SET_TARGET, VOLUME_ROWS } from '../core/defaults.js';
import { fmtVal, valLabel } from '../core/strength.js';
import { trend } from '../core/analysis.js';
import { S, save } from '../store.js';
import { today } from '../clock.js';
import { $, esc, fmtDate, ui, view, innerW, render } from './common.js';
import { idx, exInfo, series, fmtLoad, weekCounts, hardSets, bodyStats, insights, exOptions } from './log.js';
import { lineChart, weeksChart } from './charts.js';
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
    <div class="val">${esc(fmtVal(info, cur.v))}<br>${chip}</div></button>`;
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
export function renderProgress() {
  const t = today(),
    from = rangeFrom(),
    W = innerW();
  const wk = weekCounts(12),
    avg4 = wk.slice(7, 11).reduce((a, w) => a + w.n, 0) / 4,
    thisWk = wk[11].n;
  const s7 = hardSets(addDays(t, -6), t),
    s28 = hardSets(addDays(t, -27), t),
    b = bodyStats(),
    te = /** @type {Partial<BodyEntry>} */ (S.body.find(x => x.date === t) || {});
  const keys = S.settings.key.filter(k => S.exercises[k]);
  const dl = v => (v == null ? '' : `${v > 0 ? '+' : ''}${v} in 4 wks`);
  let h = `<h1>Progress</h1><p class="sub">${idx().dates.length} training days logged</p>
  <section class="card"><h3>Do this next</h3>${insights()
    .map(
      (x, i) =>
        `<div class="todo"><i>${i + 1}</i><div><b>${esc(x.t)}</b><div class="small ink2">${esc(x.d)}</div></div></div>`,
    )
    .join('')}</section>

  <section class="card"><h3>Consistency</h3>
    <div class="between"><div><span class="big">${thisWk}</span> <span class="ink2">of ${S.settings.target} this week</span></div><div class="small ink2">${avg4.toFixed(1)} a week, last 4 full weeks</div></div>
    <p class="tip" id="wtip">Tap a bar for that week.</p>${weeksChart(wk, W)}</section>

  <section class="card"><div class="between"><h3>Strength</h3><div class="seg">${['3M', '1Y', 'All'].map(r => `<button data-act="range" data-r="${r}" aria-pressed="${ui.range === r}">${r}</button>`).join('')}</div></div>
    ${keys.map(k => liftRow(k, from)).join('')}
    ${ui.detail ? detailHtml(ui.detail, from) : ''}
    <label class="f" style="margin-top:12px">Any other exercise<select data-chg="detail"><option value="">Choose…</option>${exOptions(ui.detail)}</select></label></section>

  <section class="card"><h3>Hard sets, last 7 days</h3>
    ${VOLUME_ROWS.map(m => {
      const n = s7[m] || 0,
        a = (s28[m] || 0) / 4;
      return `<div class="vol"><span>${m === 'Hamstrings & glutes' ? 'Hams & glutes' : m}</span><div class="track"><div class="fill" style="width:${clamp((n / 20) * 100, 0, 100)}%"></div><div class="mark" style="left:${(SET_TARGET / 20) * 100}%"></div></div><span class="n"><b>${n}</b> <span class="muted small">avg ${a.toFixed(0)}</span></span></div>`;
    }).join('')}
    <p class="small muted" style="margin-top:6px">Line marks ${SET_TARGET} sets, the weekly target per muscle. Avg is the last 4 weeks.</p></section>

  <section class="card"><h3>Body</h3>
    <div class="stats"><div><b>${b.weight != null ? esc(b.weight) : '–'}</b><span>kg ${dl(b.dW)}</span></div><div><b>${b.waist != null ? esc(b.waist) : '–'}</b><span>cm waist ${dl(b.dWaist)}</span></div><div><b>${b.protein}/7</b><span>protein days</span></div></div>
    ${
      b.weights.length > 1
        ? lineChart(
            b.weights.map(x => ({ date: x.date, v: x.weight })),
            { w: W, h: 44, from: b.weights[0].date, to: t, label: 'Bodyweight trend' },
          )
        : ''
    }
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
      f = id => {
        const v = parseFloat($(id).value.replace(',', '.'));
        return isFinite(v) && v > 0 ? num(v) : null;
      };
    const e = { date: t, weight: f('#bw'), waist: f('#bwaist'), protein: $('#bprot').checked };
    S.body = S.body.filter(x => x.date !== t).concat(e);
    save();
    render();
  },
};
export const changes = {
  detail(el) {
    ui.detail = el.value || null;
    render();
  },
};
