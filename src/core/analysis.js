// @ts-check
/* Reading the log: sessions per week, hard sets, trends, body stats and the "Do this next" advice. */
import { addDays, dayDiff, weekStart } from './dates.js';
import { num } from './numbers.js';
import { exInfo, series } from './strength.js';
import { SET_TARGET, VOLUME_ROWS } from './defaults.js';
/** @import { State, Session, Exercise, BodyEntry } from './data.js' */
/** @import { ExHistory } from './strength.js' */
/**
 * @typedef {{ byEx: Record<string, ExHistory[]>, sorted: Session[], dates: string[] }} Index  Sessions by date, by exercise and by day.
 * @typedef {{ start: string, n: number }} Week  A week's Monday and its training days.
 * @typedef {{ t: string, d: string }} Insight  A title and what to do.
 */

/**
 * Sessions sorted by date, each exercise's history (oldest first, only entries with sets) and the distinct training days.
 * @param {Session[]} sessions
 * @returns {Index}
 */
export function indexSessions(sessions) {
  /** @type {Record<string, ExHistory[]>} */
  const byEx = {},
    sorted = [...sessions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const s of sorted)
    for (const e of s.entries)
      if (e.sets.length) (byEx[e.ex] = byEx[e.ex] || []).push({ date: s.date, sets: e.sets, est: e.est });
  return { byEx, sorted, dates: [...new Set(sorted.map(s => s.date))] };
}
/** The latest training day, or null. @param {Index} index @returns {string|null} */
export const lastDate = index => {
  const d = index.dates;
  return d.length ? d[d.length - 1] : null;
};

/**
 * Training days per week for the last n weeks (Monday to Sunday), oldest first; the last is the current week.
 * @param {string[]} dates  distinct training days
 * @param {string} today
 * @param {number} n
 * @returns {Week[]}
 */
export function weekCounts(dates, today, n) {
  /** @type {Week[]} */
  const out = [],
    start = weekStart(today);
  for (let i = n - 1; i >= 0; i--) {
    const a = addDays(start, -7 * i),
      b = addDays(a, 6);
    out.push({ start: a, n: dates.filter(d => d >= a && d <= b).length });
  }
  return out;
}
/**
 * Hard sets per muscle between two days (inclusive): sets within 10% of that exercise's top weight that day.
 * @param {Session[]} sessions
 * @param {Record<string, Exercise>} exercises
 * @param {string} from
 * @param {string} to
 * @returns {Record<string, number>}
 */
export function hardSets(sessions, exercises, from, to) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const s of sessions) {
    if (s.date < from || s.date > to) continue;
    for (const e of s.entries) {
      if (!e.sets.length) continue;
      const top = Math.max(...e.sets.map(x => x[0]));
      const k = e.sets.filter(x => top <= 0 || x[0] >= 0.9 * top).length,
        m = exInfo(exercises, e.ex).muscle;
      out[m] = (out[m] || 0) + k;
    }
  }
  return out;
}
/**
 * % change of the latest point against the last one at least 6 weeks (and at most 150 days) earlier; null when there is none.
 * @param {{ date: string, v: number }[]} pts  oldest first
 * @returns {number|null}
 */
export function trend(pts) {
  if (pts.length < 2) return null;
  const last = pts[pts.length - 1],
    cut = addDays(last.date, -42);
  const prev = pts.filter(p => p.date <= cut && dayDiff(p.date, last.date) <= 150).pop();
  return prev ? (last.v / prev.v - 1) * 100 : null;
}
/**
 * No real gain (0.5% or less) from 4 sessions ago to the latest, when those are within 75 days.
 * @param {{ date: string, v: number }[]} pts  oldest first
 */
export function stalled(pts) {
  if (pts.length < 4) return false;
  const a = pts[pts.length - 4],
    b = pts[pts.length - 1];
  return dayDiff(a.date, b.date) <= 75 && b.v <= a.v * 1.005;
}
/**
 * Latest weight and waist, their change against the last entry at least 3 weeks earlier, protein days in the last 7 and the date of the last entry.
 * @param {BodyEntry[]} body
 * @param {string} today
 */
export function bodyStats(body, today) {
  const b = [...body].sort((x, y) => (x.date < y.date ? -1 : 1)),
    t = today;
  const pick = f => b.filter(x => x[f] != null);
  const change = f => {
    const v = pick(f);
    if (v.length < 2) return null;
    const last = v[v.length - 1],
      prev = v.filter(x => dayDiff(x.date, last.date) >= 21).pop();
    return prev ? num(last[f] - prev[f]) : null;
  };
  const w = pick('weight'),
    wa = pick('waist');
  const week = b.filter(x => dayDiff(x.date, t) < 7);
  return {
    weight: w.length ? w[w.length - 1].weight : null,
    waist: wa.length ? wa[wa.length - 1].waist : null,
    dW: change('weight'),
    dWaist: change('waist'),
    protein: week.filter(x => x.protein).length,
    last: b.length ? b[b.length - 1].date : null,
    weights: w,
  };
}
/**
 * Up to three things to do next, most important first.
 * @param {State} state
 * @param {Index} index  indexSessions(state.sessions)
 * @param {string} today
 * @returns {Insight[]}
 */
export function insights(state, index, today) {
  const S = state,
    t = today,
    last = lastDate(index);
  /** @type {Insight[]} */
  const out = [];
  if (!last)
    return [
      {
        t: 'Bring in your history',
        d: "Plan → Backup → Import, then pick history.json. Or just start today's workout.",
      },
    ];
  const gap = dayDiff(last, t);
  if (gap >= 6)
    out.push({
      t: `${gap} days since your last session`,
      d:
        gap > 14
          ? 'Go today. Start at about 90% and build back within two weeks, with no retraining block.'
          : 'Go today. Missing one more week costs more than a light session.',
    });
  const wk = weekCounts(index.dates, t, 5).slice(0, 4),
    avg = wk.reduce((a, w) => a + w.n, 0) / 4;
  if (avg < 3)
    out.push({
      t: `${avg.toFixed(1)} sessions a week over the last 4 full weeks`,
      d: `Three is the floor for progress; ${S.settings.target} is the plan.`,
    });
  const sets = hardSets(S.sessions, S.exercises, addDays(t, -27), t);
  const low = VOLUME_ROWS.slice(0, 5)
    .map(m => /** @type {[string, number]} */ ([m, (sets[m] || 0) / 4]))
    .filter(x => x[1] < 8)
    .sort((a, b) => a[1] - b[1]);
  if (low.length)
    out.push({
      t: `Low volume: ${low
        .slice(0, 3)
        .map(x => `${x[0].toLowerCase()} ${x[1].toFixed(0)}`)
        .join(', ')} hard sets a week`,
      d: `Aim for ${SET_TARGET} or more per muscle. Doing every planned set gets you there.`,
    });
  for (const name of S.settings.key) {
    const pts = series(index.byEx[name] || [], exInfo(S.exercises, name), S.settings.bar);
    if (stalled(pts) && dayDiff(pts[pts.length - 1].date, t) < 30) {
      out.push({
        t: `No progress on ${name.toLowerCase()} in 4 sessions`,
        d: 'Keep the weight and win one more rep. If that fails twice, check protein and sleep before changing the plan.',
      });
      break;
    }
  }
  const b = bodyStats(S.body, t);
  if (!b.last || dayDiff(b.last, t) > 8)
    out.push({
      t: 'Log weight and waist this week',
      d: 'Same morning each week. Waist at the navel is your abs gauge.',
    });
  else if (b.protein < 5)
    out.push({
      t: `Protein target hit ${b.protein} of the last 7 days`,
      d: `${S.settings.protein} g a day is the biggest lever you have not pulled yet.`,
    });
  if (!out.length) out.push({ t: 'On track', d: 'Keep adding reps, then weight.' });
  return out.slice(0, 3);
}
