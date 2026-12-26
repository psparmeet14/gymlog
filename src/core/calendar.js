// @ts-check
/* Training days as a calendar file (.ics): one weekly event with an alert. The phone's calendar does the reminding. */
import { addDays, pad, toDate } from './dates.js';

/** Days of the week as calendar files name them, Monday first. */
export const DAYS = [
  { code: 'MO', label: 'Mon' },
  { code: 'TU', label: 'Tue' },
  { code: 'WE', label: 'Wed' },
  { code: 'TH', label: 'Thu' },
  { code: 'FR', label: 'Fri' },
  { code: 'SA', label: 'Sat' },
  { code: 'SU', label: 'Sun' },
];
/** Times to choose from: every half hour from 05:00 to 22:00. */
export const TIMES = Array.from({ length: 35 }, (_, i) => `${pad(5 + Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`);
/** Minutes before the session that the alert goes off. */
export const ALERT_BEFORE = 30;

const SPREAD = [
  'MO',
  'MO TH',
  'MO WE FR',
  'MO TU TH FR',
  'MO TU WE FR SA',
  'MO TU WE TH FR SA',
  'MO TU WE TH FR SA SU',
];
/** Days to start from for this many sessions a week. @param {number} n */
export const spreadDays = n => SPREAD[Math.min(7, Math.max(1, Math.round(n))) - 1].split(' ');

const inOrder = days => DAYS.map(d => d.code).filter(c => days.includes(c));
/** @param {string[]} days @param {string} time */
const fileName = (days, time) => `${inOrder(days).join('-').toLowerCase()}-${time.replace(':', '')}`;
/** Where the site keeps the file for these days and time. @param {string[]} days @param {string} time */
export const calendarPath = (days, time) => `calendar/${fileName(days, time)}.ics`;

/**
 * The calendar file. With `zone` the times belong to that time zone; without it they are local wherever the phone is.
 * @param {{ days: string[], time: string, from: string, stamp: number, zone?: string, offsetAt?: (ms: number) => number }} o
 *   `from`: the first day it may start; `stamp`: when it was made, in ms; `offsetAt`: the zone's minutes ahead of UTC at a moment
 */
export function trainingFile({ days, time, from, stamp, zone, offsetAt }) {
  const chosen = inOrder(days),
    codeOf = day => DAYS[(toDate(day).getDay() + 6) % 7].code;
  let first = from;
  while (!chosen.includes(codeOf(first))) first = addDays(first, 1);
  const [h, m] = time.split(':').map(Number),
    end = h === 23 ? `${addDays(first, 1)}T00${pad(m)}00` : `${first}T${pad(h + 1)}${pad(m)}00`,
    tz = zone ? `;TZID=${zone}` : '',
    plain = s => s.replaceAll('-', '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Gymlog//Training days//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...(zone ? zoneLines(zone, offsetAt, +from.slice(0, 4)) : []),
    'BEGIN:VEVENT',
    `UID:${fileName(days, time)}@gymlog`,
    `DTSTAMP:${stampText(stamp)}Z`,
    `DTSTART${tz}:${plain(first)}T${pad(h)}${pad(m)}00`,
    `DTEND${tz}:${plain(end)}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${chosen.join(',')}`,
    'SUMMARY:Gym session',
    'DESCRIPTION:From Gymlog. To change days\\, delete this and add a new one.',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:Gym session at ${time}`,
    `TRIGGER:-PT${ALERT_BEFORE}M`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
/** A moment as "20261226T140509", read in UTC. @param {number} ms */
const stampText = ms => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '');

/**
 * Every file the site offers, one per choice of days and time. An iPhone only adds an event from a real file on the web,
 * so the build writes these (tools/build.mjs). They name no time zone: 18:00 means 18:00 on the phone.
 * @param {string} from @param {number} stamp @returns {{ path: string, text: string }[]}
 */
export function allCalendarFiles(from, stamp) {
  const codes = DAYS.map(d => d.code),
    out = [];
  for (let bits = 1; bits < 1 << codes.length; bits++) {
    const days = codes.filter((_, i) => bits & (1 << i));
    for (const time of TIMES)
      out.push({ path: calendarPath(days, time), text: trainingFile({ days, time, from, stamp }) });
  }
  return out;
}

/* ---------- time zone rules ---------- */
const DAY = 864e5;
/** "+0530" for 330. @param {number} min */
const offsetText = min => (min < 0 ? '-' : '+') + pad(Math.floor(Math.abs(min) / 60)) + pad(Math.abs(min) % 60);
/**
 * The clock changes in one year.
 * @param {(ms: number) => number} offsetAt @param {number} year
 * @returns {{ at: Date, before: number, after: number }[]}  `at`: the local time of the change, read in UTC
 */
function changes(offsetAt, year) {
  const out = [];
  for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += DAY) {
    const before = offsetAt(t),
      after = offsetAt(t + DAY);
    if (before === after) continue;
    let lo = t,
      hi = t + DAY; // the change is after lo and no later than hi
    while (hi - lo > 1000) {
      const mid = (lo + hi) / 2;
      if (offsetAt(mid) === before) lo = mid;
      else hi = mid;
    }
    out.push({ at: new Date(Math.round(hi / 60_000) * 60_000 + before * 60_000), before, after });
  }
  return out;
}
/** "2SU" or "-1SU" when the change falls on that weekday of its month every year, else null. @param {Date[]} dates */
function yearlyDay(dates) {
  const same = f => dates.every(d => f(d) === f(dates[0])),
    nth = d => Math.ceil(d.getUTCDate() / 7),
    last = d => new Date(d.getTime() + 7 * DAY).getUTCMonth() !== d.getUTCMonth(),
    code = DAYS[(dates[0].getUTCDay() + 6) % 7].code;
  if (![d => d.getUTCMonth(), d => d.getUTCDay(), d => d.getUTCHours() * 60 + d.getUTCMinutes()].every(same))
    return null;
  return dates.every(last) ? `-1${code}` : same(nth) ? `${nth(dates[0])}${code}` : null;
}
/**
 * The time zone's description, which calendar files must include: a yearly rule per clock change, or the changes of five
 * years one by one when they follow no rule.
 * @param {string} zone @param {(ms: number) => number} offsetAt @param {number} year
 */
function zoneLines(zone, offsetAt, year) {
  const years = [-1, 0, 1, 2, 3].map(n => changes(offsetAt, year + n)),
    rules = years[0].map((_, i) =>
      years.every(y => y.length === years[0].length) ? yearlyDay(years.map(y => y[i].at)) : null,
    );
  const part = (start, before, after, rule) => {
    const kind = after > before ? 'DAYLIGHT' : 'STANDARD';
    return [
      `BEGIN:${kind}`,
      `DTSTART:${start}`,
      `TZOFFSETFROM:${offsetText(before)}`,
      `TZOFFSETTO:${offsetText(after)}`,
      ...(rule ? [`RRULE:FREQ=YEARLY;${rule}`] : []),
      `END:${kind}`,
    ];
  };
  const now = offsetAt(Date.UTC(year, 0, 1));
  const parts = !years.flat().length
    ? part('19700101T000000', now, now)
    : rules.length && rules.every(Boolean)
      ? years[0].flatMap((c, i) =>
          part(stampText(c.at.getTime()), c.before, c.after, `BYMONTH=${c.at.getUTCMonth() + 1};BYDAY=${rules[i]}`),
        )
      : years.flat().flatMap(c => part(stampText(c.at.getTime()), c.before, c.after));
  return ['BEGIN:VTIMEZONE', `TZID:${zone}`, ...parts, 'END:VTIMEZONE'];
}
