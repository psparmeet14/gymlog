// @ts-check
/* Small number helpers. */

/** Rounded to 2 decimals, as a number. @param {number|string} x */
export const num = x => +(+x).toFixed(2);
/** @param {number} x @param {number} lo @param {number} hi */
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
/** Rounded to the nearest step (e.g. the smallest weight increase); unchanged apart from 2-decimal rounding when the step is 0. @param {number} x @param {number} inc */
export const roundTo = (x, inc) => (inc > 0 ? num(Math.round(x / inc) * inc) : num(x));
/** A deep copy of plain data. @template T @param {T} o @returns {T} */
export const clone = o => JSON.parse(JSON.stringify(o));
