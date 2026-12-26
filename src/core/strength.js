// @ts-check
/* Strength maths: one number per set, the best set of a session, and how loads read. */
import { INC } from './defaults.js';
import { num } from './numbers.js';
/** @import { Exercise, ExerciseType, LoggedSet } from './data.js' */
/**
 * @typedef {{ muscle: string, type: ExerciseType, inc: number, also: string[] }} ExInfo  An exercise with its weight step and helper muscles filled in.
 * @typedef {{ v: number, w: number, r: number }} Best  A set and its score.
 * @typedef {{ date: string, est?: boolean, v: number, w: number, r: number }} Point  The best set of one session.
 * @typedef {{ date: string, sets: LoggedSet[], est?: boolean }} ExHistory  One session of one exercise.
 */

/**
 * How an exercise is logged, with its weight step. Unknown exercises count as 'Other', in kg.
 * @param {Record<string, Exercise>} exercises
 * @param {string} name
 * @returns {ExInfo}
 */
export function exInfo(exercises, name) {
  /** @type {Exercise} */
  const e = exercises[name] || { muscle: 'Other', type: 'kg' };
  return { muscle: e.muscle, type: e.type, inc: e.inc != null ? e.inc : INC[e.type], also: e.also || [] };
}
/**
 * One number per set: estimated 1-rep max (Epley, reps capped at 12), or reps / seconds for bodyweight and timed exercises.
 * @param {{ type: ExerciseType }} info
 * @param {number} w  weight as logged (per side for barbell)
 * @param {number} r  reps or seconds
 * @param {number} bar  bar weight in kg
 */
export function score(info, w, r, bar) {
  if (info.type === 'time' || info.type === 'bw') return r;
  const load = info.type === 'barbell' ? 2 * w + bar : w;
  return load > 0 ? load * (1 + Math.min(r, 12) / 30) : 0;
}
/**
 * The set with the highest score, or null when none scores above 0.
 * @param {{ type: ExerciseType }} info
 * @param {LoggedSet[] | number[][]} sets
 * @param {number} bar
 * @returns {Best|null}
 */
export function bestSet(info, sets, bar) {
  /** @type {Best|null} */
  let b = null;
  for (const [w, r] of sets) {
    const v = score(info, w, r, bar);
    if (v > 0 && (!b || v > b.v)) b = { v, w, r };
  }
  return b;
}
/**
 * The best set of each session, oldest first.
 * @param {ExHistory[]} history  one exercise's sessions, oldest first
 * @param {{ type: ExerciseType }} info
 * @param {number} bar
 * @returns {Point[]}
 */
export function series(history, info, bar) {
  /** @type {Point[]} */
  const out = [];
  for (const h of history) {
    const b = bestSet(info, h.sets, bar);
    if (b) out.push({ date: h.date, est: h.est, ...b });
  }
  return out;
}
/** A score as text: "102 kg", "12 reps", "60 s". @param {{ type: ExerciseType }} info @param {number} v */
export const fmtVal = (info, v) =>
  info.type === 'time'
    ? `${Math.round(v)} s`
    : info.type === 'bw'
      ? `${num(v)} reps`
      : info.type === 'plates'
        ? `${v.toFixed(1)} pl`
        : `${Math.round(v)} kg`;
/** What a score means for this kind of exercise. @param {{ type: ExerciseType }} info */
export const valLabel = info =>
  info.type === 'time' ? 'best hold' : info.type === 'bw' ? 'best set' : 'est. 1-rep max';
/** One set as text, with barbell weight as the total: "80 kg × 8". @param {{ type: ExerciseType }} info @param {number} w @param {number} r @param {number} bar */
export function fmtLoad(info, w, r, bar) {
  if (info.type === 'time') return `${r} s`;
  if (info.type === 'bw') return `${r} reps` + (w > 0 ? ` +${w} kg` : '');
  if (info.type === 'barbell') return `${num(2 * w + bar)} kg × ${r}`;
  return `${w} ${info.type === 'plates' ? 'plates' : 'kg'} × ${r}`;
}
/** A session's sets as logged: "30×8, 30×7". @param {{ type: ExerciseType }} info @param {LoggedSet[] | number[][]} sets */
export const fmtSets = (info, sets) =>
  sets.map(([w, r]) => (info.type === 'time' ? `${r}s` : w > 0 ? `${w}×${r}` : `${r}`)).join(', ');
