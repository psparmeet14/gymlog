// @ts-check
/* Timing a workout: rest between sets and minutes since the first tick. Everything is worked out from saved times,
   so it is still right after the screen was off or the app was closed. `now` is always milliseconds, passed in. */
/** @import { Draft, Rest } from './data.js' */

const MINUTE = 60_000;
/** How long "Rest over" stays before the timer goes away. */
const OVER_FOR = 5 * MINUTE;
/** A workout left open longer than this isn't under way any more. */
const LONGEST = 6 * 60 * MINUTE;
/** Seconds added by "+30 s". */
export const REST_STEP = 30;

/** Rest after a set, in seconds: longer for heavier sets. @param {number} top  top of the rep range */
export const restSeconds = top => (top <= 6 ? 180 : top <= 10 ? 150 : top <= 12 ? 120 : 90);

/** Seconds left, 0 or less once the rest is over. @param {Rest} rest @param {number} now */
export const restLeft = (rest, now) => Math.min(rest.secs, Math.ceil(rest.secs - (now - rest.from) / 1000));
/** 30 seconds more, counted from now when the rest is already over. @param {Rest} rest @param {number} now @returns {Rest} */
export const addRest = (rest, now) =>
  restLeft(rest, now) > 0 ? { ...rest, secs: rest.secs + REST_STEP } : { from: now, secs: REST_STEP };
/** Seconds as "2:05". @param {number} secs */
export const clockText = secs => {
  const s = Math.max(0, secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Whether this is a workout being done now, not a past session or one dated by hand. @param {Draft} d */
const isLive = d => !d.editId && !d.dateSet;
/** The rest to show: running, or over for less than 5 minutes. @param {Draft|null} d @param {number} now @returns {Rest|null} */
export const restOf = (d, now) =>
  d && d.rest && isLive(d) && restLeft(d.rest, now) * 1000 >= -OVER_FOR ? d.rest : null;
/**
 * Keeps the start of the workout and the rest up to date after set `s` of exercise `i` was ticked or unticked. Changes the draft.
 * @param {Draft} d @param {number} i @param {number} s @param {number} now
 */
export function tickSet(d, i, s, now) {
  if (!isLive(d)) return;
  const sets = d.items.flatMap(it => it.sets),
    done = sets.filter(x => x.done).length;
  delete d.rest;
  if (!done) delete d.started;
  else if (d.items[i].sets[s].done) {
    if (done === 1 || minutesIn(d, now) === null) d.started = now;
    if (done < sets.length) d.rest = { from: now, secs: restSeconds(d.items[i].max) };
  }
}
/** Whole minutes since the first tick, or null when no workout is under way. @param {Draft|null} d @param {number} now @returns {number|null} */
export function minutesIn(d, now) {
  if (!d || !d.started || !isLive(d) || now - d.started >= LONGEST) return null;
  return Math.max(0, Math.floor((now - d.started) / MINUTE));
}
/** Whether a workout is under way: a set is ticked and it didn't start too long ago. @param {Draft|null} d @param {number} now */
export const isUnderway = (d, now) => minutesIn(d, now) !== null;
