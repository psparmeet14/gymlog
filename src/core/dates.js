/* Calendar days as local 'YYYY-MM-DD' strings. Pure: nothing here reads the clock. */

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const pad = n => String(n).padStart(2, '0');
/** A Date as its local calendar day. */
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A calendar day as a local Date at midnight. */
export const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
/** Whole days from a to b (negative when b is earlier). */
export const dayDiff = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
/** The Monday of the week holding s. */
export const weekStart = s => addDays(s, -((toDate(s).getDay() + 6) % 7));
/** "3 Nov", plus the year when it isn't `thisYear` or when `withYear` is set. */
export const formatDay = (s, thisYear, withYear) => {
  const d = toDate(s);
  return `${d.getDate()} ${MON[d.getMonth()]}` + (withYear || d.getFullYear() !== thisYear ? ` ${d.getFullYear()}` : '');
};
