// @ts-check
/* What to do today: targets for each exercise, easier workouts and the next workout in the rotation. */
import { dayDiff } from './dates.js';
import { num, clamp, roundTo } from './numbers.js';
import { exInfo } from './strength.js';
import { lastDate, easierDone } from './analysis.js';
/** @import { Workout, Session, Draft, DraftItem, Exercise, AddWeight } from './data.js' */
/** @import { ExInfo, ExHistory } from './strength.js' */
/** @import { Index } from './analysis.js' */
/**
 * @typedef {{ w: number|null, reps: number[], note: string }} Target  Weight for every set (null: the person picks), reps per set, and why.
 * @typedef {{ exercises: Record<string, Exercise>, index: Index, today: string, addWeight?: AddWeight }} DraftContext  What building today's workout needs.
 */

/** Holds get longer by this many seconds at a time. */
export const HOLD_STEP = 5;
/**
 * Today's target for one exercise: straight sets, add reps (or seconds) until the top of the range, then add weight.
 * `when` says how much of the exercise has to reach the top first; exercises without a weight step always take every set.
 * @param {{ sets: number, min: number, max: number }} item  sets and rep range from the plan
 * @param {{ type: ExInfo['type'], inc: number }} info  from exInfo()
 * @param {ExHistory[]} history  this exercise's sessions, oldest first
 * @param {number} [daysOff]  days since the last session of any exercise
 * @param {AddWeight} [when]
 * @returns {Target}
 */
export function targetFor(item, info, history, daysOff = 0, when = 'all') {
  const n = item.sets,
    lo = item.min,
    hi = item.max,
    inc = info.inc;
  const noLoad = info.type === 'bw' || info.type === 'time';
  if (!history.length)
    return {
      w: noLoad ? 0 : null,
      reps: Array(n).fill(lo),
      note: noLoad ? 'First time.' : `First time: pick a weight you could do ${hi} times.`,
    };
  const t = when === 'first' && inc > 0 ? firstSetTarget(item, info, history) : everySetTarget(item, info, history);
  if (daysOff > 14 && !noLoad && t.w > 0)
    return {
      w: roundTo(t.w * 0.9, inc),
      reps: Array(n).fill(lo),
      note: `Back after ${daysOff} days: about 90% to start.`,
    };
  return t;
}
const oneMore = type => (type === 'bw' ? 'One more rep.' : 'Same weight, one more rep.');

/** The weight goes up when every set reached the top of the range. Same arguments as targetFor. @returns {Target} */
function everySetTarget({ sets: n, min: lo, max: hi }, { type, inc }, history) {
  const last = history[history.length - 1];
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
        more = type === 'time' ? Math.min(HOLD_STEP, hi - r[i]) : 1;
      reps = [...r.map((x, j) => (j === i ? num(x + more) : x)), ...extra];
      note = type === 'time' ? `Hold ${num(more)} ${more === 1 ? 'second' : 'seconds'} longer.` : oneMore(type);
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
    note =
      type === 'bw' || type === 'time' ? 'Same reps or better on every set.' : 'Same weight on every set from now on.';
  }
  return { w: W, reps, note };
}

/**
 * Where one exercise stands when its first set decides. Follows the log from the start, because a new weight that was too
 * heavy has to be remembered: its first set fell below the range, so the weight goes back and two sets must reach the top.
 * @param {ExHistory[]} history  oldest first, at least one
 * @param {number} lo  bottom of the range
 * @returns {{ w: number, need: number, how: 'same'|'moved'|'missed'|'lowered' }}  The working weight, the sets that must
 *   reach the top before it goes up, and what the last session did: kept it, moved up part way, missed a new weight, or dropped to a lighter one.
 */
function standing(history, lo) {
  let w = null,
    need = 1,
    /** @type {'same'|'moved'|'missed'|'lowered'} */
    how = 'same';
  for (const { sets } of history) {
    const top = Math.max(...sets.map(s => s[0])),
      i = sets.findIndex(s => s[0] === top),
      missed = sets[i][1] < lo,
      lighter = sets.filter(s => s[0] < top && s[1] >= lo).map(s => s[0]),
      held = lighter.length ? Math.max(...lighter) : null, // the heaviest lighter weight done well enough
      before = i > 0 ? sets[i - 1][0] : null;
    const from = w === null ? held : before !== null && before > w ? before : w; // the weight before this one
    if (from !== null && top > from) {
      [w, need, how] = missed ? [from, 2, 'missed'] : [top, 1, before === from ? 'moved' : 'same'];
    } else if (missed && held !== null) [w, need, how] = [held, 1, 'lowered'];
    else [w, need, how] = [top, top === w ? need : 1, 'same'];
  }
  return { w, need, how };
}
/** The weight goes up when the first set reached the top of the range. Same arguments as targetFor. @returns {Target} */
function firstSetTarget({ sets: n, min: lo, max: hi }, { type, inc }, history) {
  const { w, need, how } = standing(history, lo),
    k = Math.min(need, n);
  if (how === 'moved') return { w, reps: Array(n).fill(lo), note: 'Carry on at the new weight.' };
  if (how === 'missed')
    return {
      w,
      reps: Array.from({ length: n }, (_, i) => (i < k ? hi : lo)),
      note: `Too heavy last time, so back a step. It goes up again after ${k === 1 ? '1 set' : `${k} sets`} of ${hi}.`,
    };
  const r = history[history.length - 1].sets.filter(s => s[0] === w).map(s => s[1]);
  if (how === 'same' && (k === 1 ? r[0] >= hi : r.filter(x => x >= hi).length >= k))
    return {
      w: num(w + inc),
      reps: Array(n).fill(lo),
      note: `${k === 1 ? 'First set' : 'Two sets'} reached ${hi}. Weight goes up.`,
    };
  const reps = Array.from({ length: n }, (_, i) => (i < r.length ? r[i] : lo)),
    i = reps.findIndex(x => x < hi);
  if (i >= 0) reps[i]++;
  return {
    w,
    reps,
    note:
      how === 'lowered'
        ? 'Too heavy last time, so back a step.'
        : oneMore(type) + (k > 1 ? ` It goes up after ${k} sets of ${hi}.` : ''),
  };
}
/**
 * The next weight to offer for the rest of today's sets, or null: the first set was ticked at the top of the range
 * (two sets after a step that was too heavy) and the sets left still have the same weight.
 * @param {DraftItem} it  the exercise in the workout in progress
 * @param {{ type: ExInfo['type'], inc: number }} info
 * @param {ExHistory[]} history  this exercise's sessions, oldest first
 * @param {AddWeight} when
 * @returns {number|null}
 */
export function stepOffer(it, info, history, when) {
  const left = it.sets.filter(s => !s.done);
  if (when !== 'first' || !(info.inc > 0) || !left.length) return null;
  const { w, done, r } = it.sets[0];
  if (w === null || left.some(s => s.w !== w)) return null;
  const now = history.length ? standing(history, it.min) : null,
    need = now && now.w === w ? now.need : 1;
  const ok =
    need === 1 ? done && r >= it.max : it.sets.filter(s => s.done && s.w === w && s.r >= it.max).length >= need;
  return ok ? num(w + info.inc) : null;
}

/**
 * Lighter sets before the first exercise: half of today's weight for 10 reps, then 70% for 4, to the nearest weight step.
 * Null when there is nothing lighter to lift: no weight yet, a bodyweight exercise, a hold or an already light weight.
 * @param {{ type: ExInfo['type'], inc: number }} info @param {number|null} w  today's weight as logged (per side for barbell)
 * @param {number} bar  bar weight in kg
 * @returns {[number, number][]|null}  weight as logged, and reps
 */
export function warmup({ type, inc }, w, bar) {
  if (!w || type === 'bw' || type === 'time') return null;
  const part = share =>
    type === 'barbell' ? Math.max(0, roundTo((share * (2 * w + bar) - bar) / 2, inc)) : roundTo(share * w, inc);
  const a = part(0.5),
    b = part(0.7);
  if (a >= w) return null;
  return b > a && b < w ? [[a, 10], [b, 4]] : [[a, 10]]; // prettier-ignore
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
  const t = targetFor(
    it,
    exInfo(ctx.exercises, it.ex),
    ctx.index.byEx[it.ex] || [],
    daysOff(ctx.index, ctx.today),
    ctx.addWeight,
  );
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
/**
 * Today's workout from one workout of the plan. After an easier workout, the rest of that week starts easier too.
 * @param {Workout} workout @param {DraftContext} ctx @param {boolean} [easy] @returns {Draft}
 */
export function makeDraft(workout, ctx, easy = easierDone(ctx.index, ctx.today) > 0) {
  const d = {
    made: ctx.today,
    date: ctx.today,
    name: workout.name,
    items: workout.items.map(it => draftItem(it, ctx)),
  };
  return easy ? easeDraft(d) : d;
}

/** Sets of each exercise in an easier workout. */
const EASY_SETS = 2;
/**
 * One exercise made easier: 2 sets at the same weight for half the top reps. Ticked sets stay, and the normal sets are kept in `full`.
 * @param {DraftItem} it @returns {DraftItem}
 */
export function easeItem(it) {
  const done = it.sets.filter(s => s.done),
    left = Math.max(0, Math.min(EASY_SETS, it.sets.length) - done.length),
    next = it.sets.find(s => !s.done);
  return {
    ...it,
    sets: [...done, ...Array.from({ length: left }, () => ({ w: next.w, r: Math.ceil(it.max / 2), done: false }))],
    full: it.sets,
  };
}
/** Today's workout made easier. @param {Draft} d @returns {Draft} */
export const easeDraft = d => ({ ...d, easy: true, items: d.items.map(easeItem) });
/** Back to the normal sets, keeping the ones ticked meanwhile. @param {Draft} d @returns {Draft} */
export function fullDraft({ easy, ...d }) {
  return {
    ...d,
    items: d.items.map(({ full, ...it }) => {
      if (!full) return it;
      const done = it.sets.filter(s => s.done);
      return { ...it, sets: [...done, ...full.slice(done.length).map(s => ({ ...s, done: false }))] };
    }),
  };
}
/** Sets ticked so far. @param {Draft} d */
export const doneCount = d => d.items.reduce((a, it) => a + it.sets.filter(s => s.done).length, 0);
/** A workout made on an earlier day with nothing ticked, not an edit and not dated by hand: replaced by a fresh one. @param {Draft} d @param {string} today */
export const isStaleDraft = (d, today) => !d.editId && !d.dateSet && d.made !== today && !doneCount(d);
