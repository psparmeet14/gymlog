/* What to do today: targets for each exercise and the next workout in the rotation. */
import { dayDiff } from './dates.js';
import { num, clamp, roundTo } from './numbers.js';
import { exInfo } from './strength.js';
import { lastDate } from './analysis.js';

/**
 * Today's target for one exercise: straight sets, add reps until the top of the range, then add weight.
 * @param item the plan item: { sets, min, max }
 * @param info from exInfo(): { type, inc }
 * @param history this exercise's sessions, oldest first: [{ date, sets: [[w, r], …] }]
 * @param daysOff days since the last session of any exercise
 * @returns {{ w: number|null, reps: number[], note: string }}
 */
export function targetFor(item, info, history, daysOff = 0) {
  const hist = history, n = item.sets, lo = item.min, hi = item.max, inc = info.inc;
  const noLoad = info.type === 'bw' || info.type === 'time';
  if (!hist.length) return { w: noLoad ? 0 : null, reps: Array(n).fill(lo), note: noLoad ? 'First time.' : `First time: pick a weight you could do ${hi} times.` };
  const last = hist[hist.length - 1];
  const ws = [...new Set(last.sets.map(s => s[0]))].sort((a, b) => b - a);
  const at = w => last.sets.filter(s => s[0] === w).map(s => s[1]);
  let W = ws[0], reps, note, r = at(W);
  if (r.length >= n) {                                   // straight sets last time
    r = r.slice(0, n);
    if (r.every(x => x >= hi)) {
      if (inc > 0) { W = num(W + inc); reps = Array(n).fill(lo); note = `Every set reached ${hi}. Weight goes up.`; }
      else { reps = r; note = 'Top of the range. Make it harder.'; }
    } else {
      const i = r.findIndex(x => x < hi);
      reps = r.map((x, j) => j === i ? x + 1 : x);
      note = 'Same weight, one more rep.';
    }
  } else {                                               // ramped last time: heaviest weight done for at least `lo`
    const ok = ws.find(w => Math.max(...at(w)) >= lo);
    if (ok !== undefined) { W = ok; const m = clamp(Math.max(...at(ok)), lo, hi); reps = Array.from({ length: n }, (_, i) => Math.max(lo, m - i)); }
    else { W = roundTo(ws[0] * 0.9, inc); reps = Array(n).fill(lo); }
    note = noLoad ? 'Same reps or better on every set.' : 'Same weight on every set from now on.';
  }
  const gap = daysOff;
  if (gap > 14 && !noLoad && W > 0) { W = roundTo(W * 0.9, inc); reps = Array(n).fill(lo); note = `Back after ${gap} days: about 90% to start.`; }
  return { w: W, reps, note };
}

/** Days since the last logged session, 0 when there is none. */
export const daysOff = (index, today) => { const l = lastDate(index); return l ? dayDiff(l, today) : 0; };

/**
 * One exercise of today's workout, with its sets filled in from the target.
 * @param ctx { exercises, index, today }: the log's exercises, indexSessions() of its sessions, and today's date
 */
export function draftItem(it, ctx) {
  const t = targetFor(it, exInfo(ctx.exercises, it.ex), ctx.index.byEx[it.ex] || [], daysOff(ctx.index, ctx.today));
  return { ex: it.ex, min: it.min, max: it.max, note: t.note, sets: t.reps.map(r => ({ w: t.w, r, done: false })) };
}
/** Index of the workout after the last one logged that is still in the plan; 0 when none is. */
export function nextPlan(plan, sorted) {
  const names = plan.map(p => p.name), ss = sorted;
  for (let i = ss.length - 1; i >= 0; i--) { const k = names.indexOf(ss[i].name); if (k >= 0) return (k + 1) % names.length; }
  return 0;
}
/** Today's workout from one workout of the plan. */
export const makeDraft = (workout, ctx) => ({ made: ctx.today, date: ctx.today, name: workout.name, items: workout.items.map(it => draftItem(it, ctx)) });
export const doneCount = d => d.items.reduce((a, it) => a + it.sets.filter(s => s.done).length, 0);
/** A workout made on an earlier day with nothing ticked, not an edit and not dated by hand: replaced by a fresh one. */
export const isStaleDraft = (d, today) => !d.editId && !d.dateSet && d.made !== today && !doneCount(d);
