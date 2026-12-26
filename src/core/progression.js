// @ts-check
/* What to do today: targets for each exercise and the next workout in the rotation. */
import { dayDiff } from './dates.js';
import { num, clamp, roundTo } from './numbers.js';
import { exInfo } from './strength.js';
import { lastDate } from './analysis.js';
/** @import { Workout, Session, Draft, DraftItem, Exercise } from './data.js' */
/** @import { ExInfo, ExHistory } from './strength.js' */
/** @import { Index } from './analysis.js' */
/**
 * @typedef {{ w: number|null, reps: number[], note: string }} Target  Weight for every set (null: the person picks), reps per set, and why.
 * @typedef {{ exercises: Record<string, Exercise>, index: Index, today: string }} DraftContext  What building today's workout needs.
 */

/** Holds get longer by this many seconds at a time. */
export const HOLD_STEP = 5;
/**
 * Today's target for one exercise: straight sets, add reps (or seconds) until the top of the range, then add weight.
 * @param {{ sets: number, min: number, max: number }} item  sets and rep range from the plan
 * @param {{ type: ExInfo['type'], inc: number }} info  from exInfo()
 * @param {ExHistory[]} history  this exercise's sessions, oldest first
 * @param {number} [daysOff]  days since the last session of any exercise
 * @returns {Target}
 */
export function targetFor(item, info, history, daysOff = 0) {
  const hist = history,
    n = item.sets,
    lo = item.min,
    hi = item.max,
    inc = info.inc;
  const noLoad = info.type === 'bw' || info.type === 'time';
  if (!hist.length)
    return {
      w: noLoad ? 0 : null,
      reps: Array(n).fill(lo),
      note: noLoad ? 'First time.' : `First time: pick a weight you could do ${hi} times.`,
    };
  const last = hist[hist.length - 1];
  const ws = [...new Set(last.sets.map(s => s[0]))].sort((a, b) => b - a);
  const at = w => last.sets.filter(s => s[0] === w).map(s => s[1]);
  let W = ws[0],
    reps,
    note,
    r = at(W);
  // Straight sets: one weight all the way (even with fewer sets than today), or today's number of sets at the top weight after lighter ones.
  if (r.length >= n || ws.length === 1) {
    r = r.slice(0, n);
    const extra = Array(n - r.length).fill(lo); // sets today's plan has that last time didn't
    if (r.every(x => x >= hi)) {
      if (inc > 0) {
        W = num(W + inc);
        reps = Array(n).fill(lo);
        note = `Every set reached ${hi}. Weight goes up.`;
      } else {
        reps = [...r, ...extra];
        note = extra.length
          ? `${extra.length} more ${extra.length === 1 ? 'set' : 'sets'} than last time.`
          : 'Top of the range. Make it harder.';
      }
    } else {
      const i = r.findIndex(x => x < hi),
        more = info.type === 'time' ? Math.min(HOLD_STEP, hi - r[i]) : 1;
      reps = [...r.map((x, j) => (j === i ? num(x + more) : x)), ...extra];
      note =
        info.type === 'time'
          ? `Hold ${num(more)} ${more === 1 ? 'second' : 'seconds'} longer.`
          : info.type === 'bw'
            ? 'One more rep.'
            : 'Same weight, one more rep.';
    }
  } else {
    // ramped last time (the weight changed between sets): heaviest weight done for at least `lo`
    const ok = ws.find(w => Math.max(...at(w)) >= lo);
    if (ok !== undefined) {
      W = ok;
      const m = clamp(Math.max(...at(ok)), lo, hi);
      reps = Array.from({ length: n }, (_, i) => Math.max(lo, m - i));
    } else {
      W = roundTo(ws[0] * 0.9, inc);
      reps = Array(n).fill(lo);
    }
    note = noLoad ? 'Same reps or better on every set.' : 'Same weight on every set from now on.';
  }
  const gap = daysOff;
  if (gap > 14 && !noLoad && W > 0) {
    W = roundTo(W * 0.9, inc);
    reps = Array(n).fill(lo);
    note = `Back after ${gap} days: about 90% to start.`;
  }
  return { w: W, reps, note };
}

/** Days since the last logged session, 0 when there is none. @param {Index} index @param {string} today */
export const daysOff = (index, today) => {
  const l = lastDate(index);
  return l ? dayDiff(l, today) : 0;
};

/**
 * One exercise of today's workout, with its sets filled in from the target.
 * @param {{ ex: string, sets: number, min: number, max: number }} it
 * @param {DraftContext} ctx
 * @returns {DraftItem}
 */
export function draftItem(it, ctx) {
  const t = targetFor(it, exInfo(ctx.exercises, it.ex), ctx.index.byEx[it.ex] || [], daysOff(ctx.index, ctx.today));
  return { ex: it.ex, min: it.min, max: it.max, note: t.note, sets: t.reps.map(r => ({ w: t.w, r, done: false })) };
}
/**
 * Index of the workout after the last one logged that is still in the plan; 0 when none is.
 * @param {Workout[]} plan
 * @param {Session[]} sorted  sessions, oldest first
 */
export function nextPlan(plan, sorted) {
  const names = plan.map(p => p.name),
    ss = sorted;
  for (let i = ss.length - 1; i >= 0; i--) {
    const k = names.indexOf(ss[i].name);
    if (k >= 0) return (k + 1) % names.length;
  }
  return 0;
}
/** Today's workout from one workout of the plan. @param {Workout} workout @param {DraftContext} ctx @returns {Draft} */
export const makeDraft = (workout, ctx) => ({
  made: ctx.today,
  date: ctx.today,
  name: workout.name,
  items: workout.items.map(it => draftItem(it, ctx)),
});
/** Sets ticked so far. @param {Draft} d */
export const doneCount = d => d.items.reduce((a, it) => a + it.sets.filter(s => s.done).length, 0);
/** A workout made on an earlier day with nothing ticked, not an edit and not dated by hand: replaced by a fresh one. @param {Draft} d @param {string} today */
export const isStaleDraft = (d, today) => !d.editId && !d.dateSet && d.made !== today && !doneCount(d);
