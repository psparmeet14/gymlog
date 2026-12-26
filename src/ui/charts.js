// @ts-check
/* Small SVG charts and the crosshair on the detail chart. */
import { toDate } from '../core/dates.js';
import { fmtVal } from '../core/strength.js';
import { $, esc, fmtDate, ui } from './common.js';
import { exInfo, fmtLoad } from './log.js';

/** @type {{ x: number, y: number, p: any }[]} */
let detailPts = [];
/**
 * A line through the points, dated along the x axis. The detail version adds a scale, dates and a crosshair.
 * @param {{ date: string, v: number }[]} pts
 * @param {{ w: number, h: number, from: string, to: string, detail?: boolean, fmt?: (v: number) => any, label?: string }} o
 */
export function lineChart(pts, o) {
  const W = o.w,
    H = o.h,
    d = o.detail,
    pl = d ? 34 : 4,
    pr = d ? 8 : 6,
    pt = d ? 8 : 5,
    pb = d ? 18 : 5;
  if (!pts.length) return `<div class="empty" style="height:${H}px">No sessions in this range</div>`;
  const t0 = toDate(o.from).getTime(),
    t1 = Math.max(toDate(o.to).getTime(), t0 + 864e5);
  let lo = Math.min(...pts.map(p => p.v)),
    hi = Math.max(...pts.map(p => p.v));
  if (hi === lo) {
    hi += 1;
    lo -= 1;
  }
  const m = (hi - lo) * 0.1;
  lo -= m;
  hi += m;
  const X = p => pl + ((toDate(p.date).getTime() - t0) / (t1 - t0)) * (W - pl - pr),
    Y = v => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
  const xy = pts.map(p => ({ x: X(p), y: Y(p.v), p }));
  const path = xy.map((q, i) => (i ? 'L' : 'M') + q.x.toFixed(1) + ' ' + q.y.toFixed(1)).join('');
  const end = xy[xy.length - 1];
  let g = '';
  if (d) {
    detailPts = xy;
    for (const v of [lo + m, (lo + hi) / 2, hi - m])
      g += `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${pl - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end">${o.fmt(v)}</text>`;
    g += `<text x="${pl}" y="${H - 4}">${fmtDate(o.from, true)}</text><text x="${W - pr}" y="${H - 4}" text-anchor="end">${fmtDate(o.to, true)}</text>`;
    g += `<line class="xh" id="xh" y1="${pt}" y2="${H - pb}" x1="-9" x2="-9"/>`;
  }
  return (
    `<svg ${d ? 'class="detail" ' : ''}width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'trend')}">${g}<path class="line" d="${path}"/>` +
    (xy.length === 1 || d ? '' : '') +
    `<circle class="dot" ${d ? 'id="xd" ' : ''}cx="${end.x.toFixed(1)}" cy="${end.y.toFixed(1)}" r="4"/></svg>`
  );
}
/** Bars of sessions per week, with the floor of 3 marked. @param {{ start: string, n: number }[]} wk @param {number} W */
export function weeksChart(wk, W) {
  const H = 78,
    pt = 6,
    pb = 16,
    G = 46,
    step = (W - G) / wk.length,
    bw = Math.min(18, step - 4),
    max = Math.max(5, ...wk.map(w => w.n));
  const Y = n => pt + (1 - n / max) * (H - pt - pb);
  let g = `<line class="ref" x1="0" x2="${W - G + 4}" y1="${Y(3)}" y2="${Y(3)}"/><text x="${W}" y="${Y(3) + 3}" text-anchor="end">floor 3</text>`;
  wk.forEach((w, i) => {
    const x = i * step + (step - bw) / 2,
      h = Math.max(w.n ? 3 : 0, H - pb - Y(w.n)),
      lastBar = i === wk.length - 1;
    g += `<rect class="bar${lastBar ? '' : ' dim'}" data-tip="Week of ${fmtDate(w.start)}: ${w.n} session${w.n === 1 ? '' : 's'}" x="${x.toFixed(1)}" y="${(H - pb - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, h / 2)}"/>`;
    g += `<rect data-tip="Week of ${fmtDate(w.start)}: ${w.n} session${w.n === 1 ? '' : 's'}" x="${(i * step).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${H - pb}" fill="transparent"/>`;
  });
  g += `<line class="grid" x1="0" x2="${W - G + 4}" y1="${H - pb}" y2="${H - pb}"/><text x="2" y="${H - 4}">${fmtDate(wk[0].start)}</text><text x="${W - G}" y="${H - 4}" text-anchor="end">this week</text>`;
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sessions per week, last ${wk.length} weeks">${g}</svg>`;
}
/** Moves the crosshair to the session nearest the pointer and describes it. @param {PointerEvent} e */
export function probe(e) {
  // crosshair on the detail chart
  const svg = /** @type {Element} */ (e.target).closest('svg.detail');
  if (!svg || !detailPts.length) return;
  const x = e.clientX - svg.getBoundingClientRect().left;
  const q = detailPts.reduce((a, p) => (Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a)),
    info = exInfo(ui.detail);
  const xh = $('#xh', svg),
    xd = $('#xd', svg);
  xh.setAttribute('x1', q.x);
  xh.setAttribute('x2', q.x);
  xd.setAttribute('cx', q.x);
  xd.setAttribute('cy', q.y);
  $('#tip').textContent = `${fmtDate(q.p.date, true)} · ${fmtLoad(info, q.p.w, q.p.r)} · ${fmtVal(info, q.p.v)}`;
}
