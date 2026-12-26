// @ts-check
/* The log as the screens read it: the pure functions in src/core applied to the current data and today's date. */
import * as GymlogData from '../core/data.js';
import {
  exInfo as exerciseInfo,
  bestSet as bestSetOf,
  series as seriesOf,
  fmtLoad as fmtLoadOf,
} from '../core/strength.js';
import { draftItem, nextPlan as nextWorkout, makeDraft as makeDraftOf, isStaleDraft } from '../core/progression.js';
import {
  lastDate as lastDay,
  weekCounts as weekCountsOf,
  volume as volumeOf,
  attendance as attendanceOf,
  bodyStats as bodyStatsOf,
  insights as insightsOf,
} from '../core/analysis.js';
import { S, index as idx, save } from '../store.js';
import { today } from '../clock.js';
import { esc } from './common.js';
/** @import { ExInfo } from '../core/strength.js' */

export { idx };
export const MUSCLES = GymlogData.MUSCLES;
export const UNIT = { barbell: 'kg per side', kg: 'kg', plates: 'plates', bw: 'added kg', time: '' };
export const TYPE_LABEL = {
  barbell: 'Barbell (kg per side)',
  kg: 'Dumbbell / machine (kg)',
  plates: 'Stack (plates)',
  bw: 'Bodyweight',
  time: 'Timed (seconds)',
};

/** @param {string} name */
export const exInfo = name => exerciseInfo(S.exercises, name);
export const lastDate = () => lastDay(idx());
/** @param {{ type: ExInfo['type'] }} info @param {number[][]} sets */
export const bestSet = (info, sets) => bestSetOf(info, sets, S.settings.bar);
/** @param {string} name */
export const series = name => seriesOf(idx().byEx[name] || [], exInfo(name), S.settings.bar);
/** @param {{ type: ExInfo['type'] }} info @param {number} w @param {number} r */
export const fmtLoad = (info, w, r) => fmtLoadOf(info, w, r, S.settings.bar);
const draftCtx = () => ({ exercises: S.exercises, index: idx(), today: today() });
/** @param {{ ex: string, sets: number, min: number, max: number }} it */
export const mkItem = it => draftItem(it, draftCtx());
export const nextPlan = () => nextWorkout(S.plan, idx().sorted);
/** @param {number} pi */
export const makeDraft = pi => makeDraftOf(S.plan[pi], draftCtx());
/** Today's workout: the one in progress, or a new one from the next workout in the plan. */
export function getDraft() {
  let d = S.draft;
  if (d && isStaleDraft(d, today())) d = null;
  if (!d && S.plan.length) {
    d = S.draft = makeDraft(nextPlan());
    save();
  }
  return d;
}
/** @param {number} n */
export const weekCounts = n => weekCountsOf(idx().dates, today(), n);
export const attendance = () => attendanceOf(idx().dates, today());
export const volume = () => volumeOf(S, today());
export const bodyStats = () => bodyStatsOf(S.body, today());
export const insights = () => insightsOf(S, idx(), today());

/** Exercises grouped by muscle, as <option>s. @param {string} [sel] */
export function exOptions(sel) {
  const by = {};
  for (const [n, e] of Object.entries(S.exercises)) (by[e.muscle] = by[e.muscle] || []).push(n);
  return MUSCLES.filter(m => by[m])
    .map(
      m =>
        `<optgroup label="${esc(m)}">${by[m]
          .sort()
          .map(n => `<option${n === sel ? ' selected' : ''}>${esc(n)}</option>`)
          .join('')}</optgroup>`,
    )
    .join('');
}
