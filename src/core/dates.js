// @ts-check
/* Calendar days as local 'YYYY-MM-DD' strings. Pure: nothing here reads the clock. */

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** @param {number} n */
export const pad = n => String(n).padStart(2, '0');
/** A Date as its local calendar day. @param {Date} d */
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A calendar day as a local Date at midnight. @param {string} s */
export const toDate = s => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
/** Whole days from a to b (negative when b is earlier). @param {string} a @param {string} b */
export const dayDiff = (a, b) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 864e5);
/** @param {string} s @param {number} n */
export const addDays = (s, n) => {
  const d = toDate(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
/** The Monday of the week holding s. @param {string} s */
export const weekStart = s => addDays(s, -((toDate(s).getDay() + 6) % 7));
/** "3 Nov", plus the year when it isn't `thisYear` or when `withYear` is set. @param {string} s @param {number} thisYear @param {boolean} [withYear] */
export const formatDay = (s, thisYear, withYear) => {
  const d = toDate(s);
  return (
    `${d.getDate()} ${MON[d.getMonth()]}` + (withYear || d.getFullYear() !== thisYear ? ` ${d.getFullYear()}` : '')
  );
};
