// @ts-check
/* Reading the log: sessions per week, hard sets, trends, body stats and the "Do this next" advice. */
import { addDays, dayDiff, formatDay, weekStart } from './dates.js';
import { num, roundTo } from './numbers.js';
import { exInfo, series, fmtVal } from './strength.js';
import { MUSCLES } from './data.js';
/** @import { State, Session, Exercise, BodyEntry, Workout } from './data.js' */
/** @import { ExHistory } from './strength.js' */
/**
 * @typedef {{ byEx: Record<string, ExHistory[]>, sorted: Session[], dates: string[] }} Index  Sessions by date, by exercise and by day.
 * @typedef {{ start: string, n: number }} Week  A week's Monday and its training days.
 * @typedef {{ muscle: string, week: number, avg: number, planned: number }} MuscleVolume  Hard sets in the last 7 days, a week on average and in the plan.
 * @typedef {{ t: string, d: string, why: string, action: 'workout'|'weight'|'protein'|null }} Insight  A title, what to do, how it was worked out, and what a button can start.
 */

/**
 * Sessions sorted by date, each exercise's history (oldest first, only entries with sets) and the distinct training days.
 * Easier sessions are left out of the exercise histories, so targets, trends and the check for stuck lifts never see them.
 * @param {Session[]} sessions
 * @returns {Index}
 */
export function indexSessions(sessions) {
  /** @type {Record<string, ExHistory[]>} */
  const byEx = {},
    sorted = [...sessions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const s of sorted.filter(s => !s.easy))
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
 * Training days in the last 4 full weeks (Monday to Sunday), this week not counted.
 * `covered`: the log goes back to the first of those days, so the average is fair.
 * @param {string[]} dates  distinct training days, oldest first
 * @param {string} today
 */
export function attendance(dates, today) {
  const from = addDays(weekStart(today), -28),
    to = addDays(from, 27),
    days = dates.filter(d => d >= from && d <= to).length;
  return { days, perWeek: days / 4, from, to, covered: dates.length > 0 && dates[0] <= from };
}
/** Fewer training days than this in a week is too few. */
const FLOOR = 3;
/** Sessions from one day to another, inclusive. @param {Index} index @param {string} from @param {string} to */
const between = (index, from, to) => index.sorted.filter(s => s.date >= from && s.date <= to);
/** Easier sessions this week, Monday to Sunday. @param {Index} index @param {string} today */
export function easierDone(index, today) {
  const from = weekStart(today);
  return between(index, from, addDays(from, 6)).filter(s => s.easy).length;
}
/**
 * Full weeks in a row, back from last week, with 3 or more training days and no easier session.
 * @param {Index} index @param {string} today
 */
export function steadyWeeks(index, today) {
  for (let n = 0, from = addDays(weekStart(today), -7); ; n++, from = addDays(from, -7)) {
    const week = between(index, from, addDays(from, 6));
    if (new Set(week.map(s => s.date)).size < FLOOR || week.some(s => s.easy)) return n;
  }
}
/** What a helper muscle gets for each set. */
const HELPER_CREDIT = 0.5;
/**
 * Hard sets per muscle between two days (inclusive): sets within 10% of that exercise's top weight that day. Helper muscles get half a set each.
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
        info = exInfo(exercises, e.ex);
      out[info.muscle] = (out[info.muscle] || 0) + k;
      for (const m of info.also) out[m] = (out[m] || 0) + k * HELPER_CREDIT;
    }
  }
  return out;
}
/**
 * Sets a week the plan gives each muscle: its sets across the rotation × sessions a week ÷ workouts in the rotation.
 * `direct` counts sets where it is the main muscle; `total` adds half a set for each set it helps with.
 * @param {Workout[]} plan
 * @param {Record<string, Exercise>} exercises
 * @param {number} perWeek  sessions a week
 * @returns {Record<string, { direct: number, total: number }>}
 */
export function plannedSets(plan, exercises, perWeek) {
  /** @type {Record<string, { direct: number, total: number }>} */
  const out = {};
  const add = (m, direct, total) => {
    const o = (out[m] = out[m] || { direct: 0, total: 0 });
    o.direct = num(o.direct + direct);
    o.total = num(o.total + total);
  };
  for (const p of plan)
    for (const it of p.items) {
      const info = exInfo(exercises, it.ex),
        n = (it.sets * perWeek) / plan.length;
      add(info.muscle, n, n);
      for (const m of info.also) add(m, 0, n * HELPER_CREDIT);
    }
  return out;
}
/**
 * Done against planned for every muscle, helper muscles at half credit. "Other" only when it has sets.
 * @param {State} state
 * @param {string} today
 * @returns {MuscleVolume[]}
 */
export function volume(state, today) {
  const { from, to } = attendance([], today),
    week = hardSets(state.sessions, state.exercises, addDays(today, -6), today),
    four = hardSets(state.sessions, state.exercises, from, to),
    plan = plannedSets(state.plan, state.exercises, state.settings.target);
  return MUSCLES.map(m => ({
    muscle: m,
    week: week[m] || 0,
    avg: (four[m] || 0) / 4,
    planned: plan[m] ? plan[m].total : 0,
  })).filter(r => r.week || r.avg || r.planned);
}
/** A number of sets as text, to the nearest half: "7.5". @param {number} n */
export const setCount = n => String(roundTo(n, 0.5));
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
/** "a, b and c". @param {string[]} xs */
export const list = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const days = n => `${n} day${n === 1 ? '' : 's'}`;

/**
 * Training often enough: one item at most, because a missed week also lowers everything after it.
 * @param {State} S @param {Index} index @param {string} today @returns {Insight|null}
 */
function attendanceAdvice(S, index, today) {
  const last = lastDate(index),
    gap = dayDiff(last, today),
    a = attendance(index.dates, today),
    avg = a.perWeek.toFixed(1),
    target = S.settings.target,
    action = gap === 0 ? null : 'workout';
  if (gap >= LONG_GAP)
    return {
      t: `${gap} days since your last session`,
      d:
        gap > 14
          ? 'Train today: your target weights are already lowered to about 90%.'
          : 'Train today, even if you only have time for part of the workout.',
      why: `Your last logged session was on ${formatDay(last, +today.slice(0, 4))}. This shows after 6 days without one. After 14 days your targets start lower, so you can ease back in.`,
      action,
    };
  if (!a.covered) return null; // a new log: the average would count weeks before it began
  const counted = `You trained on ${days(a.days)} in the last 4 full weeks, Monday to Sunday, which is ${avg} a week.`;
  if (a.perWeek < FLOOR)
    return {
      t: `${avg} sessions a week over the last 4 full weeks`,
      d: 'Train at least 3 times this week.',
      why: `${counted} Below 3, most muscles miss too many of their planned sets, so this comes before anything else.`,
      action,
    };
  if (a.perWeek < ENOUGH * target)
    return {
      t: `${avg} of ${target} planned sessions a week`,
      d: `Add a session this week, or set Sessions / week to ${Math.round(a.perWeek)} in Plan if that suits you better.`,
      why: `${counted} Your plan is set to ${target}. Until the two are close, every muscle falls short of its planned sets, even when you do every set.`,
      action,
    };
  return null;
}
/** Days off that come before any other advice. */
const LONG_GAP = 6;
/** Steady weeks after which an easier one is due. */
const EASIER_AFTER = 8;
/**
 * An easier week: due after 8 steady ones, or under way. Null after a break, which was a rest already.
 * @param {Index} index @param {string} today @returns {Insight|null}
 */
function easierAdvice(index, today) {
  const gap = dayDiff(lastDate(index), today),
    done = easierDone(index, today),
    weeks = steadyWeeks(index, today),
    action = gap === 0 ? null : 'workout';
  if (gap >= LONG_GAP) return null;
  if (done)
    return {
      t: `Easier week: ${done} session${done === 1 ? '' : 's'} done`,
      d: 'Keep the rest of this week easier too. Normal targets are back on Monday.',
      why: 'Every workout you start this week opens with "Easier workout" on, and you can turn it off there. Easier sessions count as training days, but your targets, trends and the check for stuck lifts ignore them. Other advice is back on Monday.',
      action,
    };
  if (weeks < EASIER_AFTER) return null;
  return {
    t: `${weeks} weeks in a row with ${FLOOR} or more sessions`,
    d: 'Make this week an easier one: turn on "Easier workout" before you start.',
    why: `You trained ${FLOOR} or more times in each of the last ${weeks} full weeks, Monday to Sunday. After ${EASIER_AFTER}, a lighter week lets your joints and muscles recover, so the weights can keep going up. You use the same weights for 2 sets of each exercise and half the reps, and your targets then carry on where they were. Other advice is back after the easier week.`,
    action,
  };
}
/** Less than this share of the plan is worth pointing out. */
const ENOUGH = 0.8;
/**
 * Muscles that get under 80% of their planned sets because sets were skipped, not because sessions were.
 * @param {State} S @param {Index} index @param {string} today @returns {Insight|null}
 */
function volumeAdvice(S, index, today) {
  const came = Math.min(1, attendance(index.dates, today).perWeek / S.settings.target);
  const low = volume(S, today)
    .filter(r => r.planned && r.avg < ENOUGH * r.planned * came)
    .sort((a, b) => a.avg / a.planned - b.avg / b.planned);
  if (!low.length) return null;
  return {
    t: `${low[0].muscle}: ${setCount(low[0].avg)} of ${setCount(low[0].planned)} planned sets a week`,
    d: `Do every planned set for ${list(low.slice(0, 3).map(r => r.muscle.toLowerCase()))} this week.`,
    why: "A hard set is any set within 10% of your heaviest weight that day, so warm-ups don't count. Muscles that help in an exercise get half a set. This is your average over the last 4 full weeks, and it shows when a muscle gets less than 80% of its plan.",
    action: null,
  };
}
/**
 * The first key lift that hasn't moved in 4 sessions.
 * @param {State} S @param {Index} index @param {string} today @returns {Insight|null}
 */
function stallAdvice(S, index, today) {
  for (const name of S.settings.key) {
    const info = exInfo(S.exercises, name),
      pts = series(index.byEx[name] || [], info, S.settings.bar);
    if (!stalled(pts) || dayDiff(pts[pts.length - 1].date, today) >= 30) continue;
    const a = pts[pts.length - 4],
      b = pts[pts.length - 1],
      on = p => `${fmtVal(info, p.v)} on ${formatDay(p.date, +today.slice(0, 4))}`;
    const what =
      info.type === 'time'
        ? 'Your best hold'
        : info.type === 'bw'
          ? 'Your best set'
          : 'Your est. 1-rep max (the most you could probably lift once)';
    return {
      t: `${name}: no gain in 4 sessions`,
      d:
        info.type === 'time'
          ? 'Next time, hold one set 5 seconds longer.'
          : info.type === 'bw'
            ? 'Next time, get one more rep on one set.'
            : 'Next time, keep the weight and get one more rep on one set.',
      why: `${what} went from ${on(a)} to ${on(b)}. This shows when a lift under Strength gains 0.5% or less over 4 sessions.`,
      action: null,
    };
  }
  return null;
}
/** Weight, waist and protein. @param {State} S @param {string} today @returns {Insight|null} */
function bodyAdvice(S, today) {
  const b = bodyStats(S.body, today),
    gap = b.last ? dayDiff(b.last, today) : null;
  if (gap === null || gap > 8)
    return {
      t: gap === null ? 'Weight and waist: not logged yet' : `Weight and waist: not logged for ${days(gap)}`,
      d: 'Weigh yourself and measure your waist at the navel, in the morning before breakfast.',
      why: 'Weight jumps around from day to day, so one reading a week, taken the same way each time, shows where you are heading. This shows after 8 days without an entry.',
      action: 'weight',
    };
  if (b.protein < 5)
    return {
      t: `Protein: target hit on ${b.protein} of the last 7 days`,
      d: `Eat ${S.settings.protein} g of protein today, then tick it under Body.`,
      why: `Your muscles are built from protein, so training pays off less without enough of it. This counts the days you ticked "Hit ${S.settings.protein} g protein today", and shows below 5 of 7.`,
      action: 'protein',
    };
  return null;
}
/**
 * Up to three things to do next, most important first. Low volume isn't listed when missed sessions explain it.
 * Advice from the 4-week average waits until the log covers those weeks.
 * An easier week, due or under way, replaces everything about training: "every planned set" or "one more rep" would contradict it.
 * @param {State} state
 * @param {Index} index  indexSessions(state.sessions)
 * @param {string} today
 * @returns {Insight[]}
 */
export function insights(state, index, today) {
  if (!lastDate(index))
    return [
      {
        t: 'No workouts logged yet',
        d: "Start today's workout, or bring in a file you saved earlier with Plan → Backup → Import.",
        why: 'Gymlog works out your targets and this advice from the workouts you log, so it needs at least one.',
        action: 'workout',
      },
    ];
  const easier = easierAdvice(index, today),
    often = attendanceAdvice(state, index, today),
    { covered, perWeek } = attendance(index.dates, today),
    n = index.sorted.length;
  const training = easier
    ? [easier]
    : [often, often || !covered ? null : volumeAdvice(state, index, today), stallAdvice(state, index, today)];
  const out = [...training, bodyAdvice(state, today)].filter(x => x !== null);
  if (out.length) return out.slice(0, 3);
  return [
    {
      t: covered
        ? `On track: ${perWeek.toFixed(1)} sessions a week`
        : `On track: ${n} session${n === 1 ? '' : 's'} logged so far`,
      d: "Follow today's targets: more reps first, then more weight.",
      why: covered
        ? 'You train about as often as you planned, no muscle is far behind its planned sets, no lift under Strength is stuck, and your weight and protein are logged.'
        : 'No lift under Strength is stuck, and your weight and protein are logged. Advice on sessions a week and planned sets starts once your log covers 4 full weeks, Monday to Sunday.',
      action: null,
    },
  ];
}
