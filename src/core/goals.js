// @ts-check
/* Goals: the "Your numbers" calculator, and how body weight moves against the goal. The rules are in Appendix A of docs/ROADMAP.md. */
import { SENSIBLE } from './data.js';
import { dayDiff } from './dates.js';
import { num, roundTo } from './numbers.js';
/** @import { BodyEntry, Goal, Sex, Daily } from './data.js' */

/** @type {Record<Goal, string>} */
export const GOAL_LABEL = { lose: 'Lose fat', maintain: 'Maintain', gain: 'Gain muscle' };
export const ADULT = 18;
/** Values outside these are taken as slips, like a height in metres. @type {Record<'age'|'height'|'weight'|'sessions', [number, number]>} */
const LIMITS = { ...SENSIBLE, weight: [30, 400], sessions: [0, 14] };
/** @param {keyof typeof LIMITS} field @param {number|null} n */
export const isSensible = (field, n) => n !== null && n >= LIMITS[field][0] && n <= LIMITS[field][1];

/** Body mass index. @param {number} kg @param {number} cm */
export const bmi = (kg, cm) => kg / (cm / 100) ** 2;
/** @param {number|null} kg @param {number|null} cm  false when either isn't known */
export const isUnderweight = (kg, cm) => kg !== null && cm !== null && bmi(kg, cm) < 18.5;

/** What a day burns, as a multiple of what the body burns at rest. @param {number} sessions  a week @param {Daily} daily */
export function activity(sessions, daily) {
  const training = sessions < 1 ? 1.2 : sessions < 4 ? 1.375 : sessions < 6 ? 1.55 : 1.725;
  return Math.min(1.9, training + { sit: 0, feet: 0.1, physical: 0.2 }[daily]);
}
const CHANGE = { lose: 0.8, maintain: 1, gain: 1.1 };
const FLOOR = { male: 1500, female: 1200 };
const STEP = 200; // the most that "eat 100–200 calories less" takes off
/**
 * @typedef {{ sex: Sex|null, age: number|null, height: number|null, weight: number|null, sessions: number|null, daily: Daily, goal: Goal|null }} Person  null: not filled in.
 * @typedef {{ kind: 'ok', rest: number, times: number, burn: number, calories: number, protein: number, fat: number, carbs: number, perKg: number, proteinWeight: number, floored: boolean, loss: 'little'|'none'|null, noLess: boolean }} Numbers
 *   A day's targets. `rest`: burned at rest. `proteinWeight`: the weight protein is counted on. `floored`: raised to the lowest target shown.
 *   `loss`: what is left of losing fat when that takes away more than half of the cut.
 *   `noLess`: eating 100–200 calories less could go under the lowest target.
 * @typedef {Numbers | { kind: 'young' } | { kind: 'underweight' } | { kind: 'wrong', field: keyof typeof LIMITS } | { kind: 'missing', fields: (keyof Person)[] }} Result
 */
/** Calories and grams a day for a goal. No numbers under 18, or for losing fat when underweight. @param {Person} p @returns {Result} */
export function yourNumbers(p) {
  if (isSensible('age', p.age) && p.age < ADULT) return { kind: 'young' };
  for (const field of /** @type {(keyof typeof LIMITS)[]} */ (Object.keys(LIMITS)))
    if (p[field] !== null && !isSensible(field, p[field])) return { kind: 'wrong', field };
  const fields = /** @type {(keyof Person)[]} */ (Object.keys(p)).filter(k => p[k] === null);
  if (fields.length) return { kind: 'missing', fields };
  if (p.goal === 'lose' && isUnderweight(p.weight, p.height)) return { kind: 'underweight' };

  const rest = 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === 'male' ? 5 : -161),
    times = activity(p.sessions, p.daily),
    burn = rest * times,
    target = burn * CHANGE[p.goal],
    floored = target < FLOOR[p.sex],
    calories = floored ? FLOOR[p.sex] : roundTo(target, 50),
    cut = 1 - calories / burn,
    loss = !floored || p.goal !== 'lose' || cut >= (1 - CHANGE.lose) / 2 ? null : cut > 0 ? 'little' : 'none';
  const perKg = p.goal === 'lose' ? 2.2 : 1.8,
    proteinWeight = bmi(p.weight, p.height) > 30 ? 25 * (p.height / 100) ** 2 : p.weight,
    protein = roundTo(perKg * proteinWeight, 5),
    fat = roundTo((calories * 0.25) / 9, 5),
    carbs = roundTo(Math.max(0, calories - protein * 4 - fat * 9) / 4, 5);
  return {
    kind: 'ok',
    rest,
    times,
    burn,
    calories,
    protein,
    fat,
    carbs,
    perKg,
    proteinWeight,
    floored,
    loss,
    noLess: calories - STEP < FLOOR[p.sex],
  };
}

export const WEIGH_INS = 4; // how many a week needs before its average is used
/** The average weight of the 7 days that ended `ago` days ago, or null with too few weigh-ins. @param {BodyEntry[]} body @param {string} today @param {number} ago */
function weekAverage(body, today, ago) {
  const kg = body
    .filter(b => b.weight !== null && dayDiff(b.date, today) >= ago && dayDiff(b.date, today) < ago + 7)
    .map(b => b.weight);
  return kg.length < WEIGH_INS ? null : { kg: kg.reduce((a, b) => a + b, 0) / kg.length, n: kg.length };
}
/**
 * The last 7 days' average weight against the 7 days before and, with enough weigh-ins then, against 4 weeks earlier.
 * Null without enough weigh-ins in both of the last two weeks. `pct` and `monthPct` are changes as a percentage of body weight.
 * @param {BodyEntry[]} body @param {string} today
 */
export function weeklyWeight(body, today) {
  const now = weekAverage(body, today, 0),
    before = weekAverage(body, today, 7),
    month = weekAverage(body, today, 28);
  if (!now || !before) return null;
  const pct = then => ((now.kg - then.kg) / then.kg) * 100;
  return {
    kg: now.kg,
    n: now.n,
    nBefore: before.n,
    change: now.kg - before.kg,
    pct: pct(before),
    monthPct: month && pct(month),
  };
}
/** @typedef {NonNullable<ReturnType<typeof weeklyWeight>>} WeeklyWeight */

const NEXT = 'If next week is the same, ';
const MORE = 'eat 100–200 calories more a day.',
  LESS = 'eat 100–200 calories less a day',
  WALK = 'walk more. Eating less would take you under the lowest target Gymlog shows.';
export const YOUNG =
  'These targets are for adults. If you are under 18, talk to a doctor or coach about eating and weight.';
export const UNDERWEIGHT =
  'Your weight is low for your height, so there is no target for losing fat. Talk to a doctor before trying to lose weight.';
/** One decimal, half away from zero (0.75 can arrive as 0.7499…). What is shown and what is judged both use it, so the advice never contradicts the number beside it. @param {number} x */
export const shown = x => (Math.sign(x) * Math.round(Math.abs(x) * 10 + 1e-6)) / 10;
/**
 * One line on the week's change against the goal's pace: lose 0.5–1% a week, hold within 0.25% a week, or gain 0.5–1% a month.
 * Never tells someone under 18 or underweight to eat less, nor anyone whose target is too close to the lowest one for that.
 * @param {Goal|null} goal @param {WeeklyWeight} w @param {Omit<Person, 'weight'|'goal'>} who @returns {string}
 */
export function paceAdvice(goal, w, who) {
  const { age, height } = who;
  if (goal === null) return 'Choose a goal to see whether this is on pace.';
  if (age !== null && age < ADULT) return YOUNG;
  const low = isUnderweight(w.kg, height),
    r = yourNumbers({ sex: who.sex, age, height, weight: w.kg, sessions: who.sessions, daily: who.daily, goal }),
    noLess = r.kind === 'ok' && r.noLess,
    slowDown = noLess ? WALK : `${LESS} or walk more.`;
  if (goal === 'lose') {
    if (low) return UNDERWEIGHT;
    const lost = shown(-w.pct);
    if (lost > 1) return `Faster than the 0.5–1% a week to aim for. ${NEXT}${MORE}`;
    if (lost >= 0.5) return 'On pace to lose fat: 0.5–1% a week.';
    return `${lost > 0 ? 'Slower than the 0.5–1% a week to aim for' : 'Not going down yet. Aim for 0.5–1% a week'}. ${NEXT}${slowDown}`;
  }
  if (goal === 'maintain') {
    if (Math.abs(num(w.pct)) <= 0.25) return 'Holding steady: within 0.25% a week.';
    if (w.pct < 0) return `Going down by more than 0.25% a week. ${NEXT}${MORE}`;
    return `Going up by more than 0.25% a week.${low ? '' : ` ${NEXT}${slowDown}`}`;
  }
  if (w.monthPct === null)
    return `Too early to judge. Gaining 0.5–1% a month is slow, so this compares weeks 4 weeks apart, with at least ${WEIGH_INS} weigh-ins in each.`;
  const gained = shown(w.monthPct),
    since = `${gained > 0 ? `Up ${gained}%` : gained < 0 ? `Down ${-gained}%` : 'No change'} in 4 weeks`;
  if (gained > 1)
    return `${since}: faster than the 0.5–1% a month to aim for.${low ? '' : ` ${noLess ? `W${WALK.slice(1)}` : `E${LESS.slice(1)}.`}`}`;
  if (gained >= 0.5) return `${since}: on pace to gain muscle, 0.5–1% a month.`;
  return `${since}: slower than the 0.5–1% a month to aim for. E${MORE.slice(1)}`;
}

/** Waist as a part of height, cut (not rounded) to 2 decimals so that 0.50 is never shown for a waist under half. @param {number} waist @param {number} height  both in cm */
export const waistToHeight = (waist, height) => (Math.floor((waist / height) * 100 + 1e-9) / 100).toFixed(2);
