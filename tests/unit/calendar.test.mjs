import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAYS, TIMES, spreadDays, trainingFile, calendarPath, allCalendarFiles } from '../../src/core/calendar.js';

/** Minutes ahead of UTC in a time zone. */
const offsetIn = zone => {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
  return ms => {
    const m = /GMT(?:([+-])(\d\d):(\d\d))?/.exec(f.format(new Date(ms)));
    return m[1] ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0;
  };
};
const file = (zone, more = {}) =>
  trainingFile({
    days: ['MO', 'TU', 'TH', 'FR'],
    time: '18:00',
    from: '2026-12-26',
    stamp: Date.UTC(2026, 11, 26, 14, 5, 9),
    ...(zone && { zone, offsetAt: more.offsetAt || offsetIn(zone) }),
    ...more,
  });
const lines = text => text.split('\r\n');
const zonePart = text =>
  lines(text).slice(lines(text).indexOf('BEGIN:VTIMEZONE'), lines(text).indexOf('END:VTIMEZONE') + 1);

test('one weekly event on the chosen days, with an alert 30 minutes before', () => {
  const all = lines(file(null));
  assert.deepEqual(all, [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Gymlog//Training days//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    'UID:mo-tu-th-fr-1800@gymlog',
    'DTSTAMP:20261226T140509Z',
    'DTSTART:20261228T180000',
    'DTEND:20261228T190000',
    'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,TH,FR',
    'SUMMARY:Gym session',
    'DESCRIPTION:From Gymlog. To change days\\, delete this and add a new one.',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Gym session at 18:00',
    'TRIGGER:-PT30M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]);
});

test('starts on the first chosen day from today, in week order whatever order they were picked in', () => {
  const start = (days, from) => /DTSTART:(\d+)/.exec(file(null, { days, from }))[1];
  assert.equal(start(['WE'], '2026-12-26'), '20261230'); // a Saturday
  assert.equal(start(['SA'], '2026-12-26'), '20261226'); // today
  assert.equal(start(['FR', 'MO'], '2026-12-26'), '20261228');
  assert.match(file(null, { days: ['FR', 'MO'] }), /BYDAY=MO,FR\r\n/);
});

test('a late session ends the next day', () => {
  const text = file(null, { days: ['TH'], time: '23:30', from: '2026-12-31' });
  assert.match(text, /DTSTART:20261231T233000\r\nDTEND:20270101T003000/);
});

test('with a time zone, the times name it and its clock changes are described', () => {
  const text = file('America/Toronto');
  assert.match(text, /DTSTART;TZID=America\/Toronto:20261228T180000\r\nDTEND;TZID=America\/Toronto:20261228T190000/);
  assert.deepEqual(zonePart(text), [
    'BEGIN:VTIMEZONE',
    'TZID:America/Toronto',
    'BEGIN:DAYLIGHT',
    'DTSTART:20250309T020000',
    'TZOFFSETFROM:-0500',
    'TZOFFSETTO:-0400',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'DTSTART:20251102T020000',
    'TZOFFSETFROM:-0400',
    'TZOFFSETTO:-0500',
    'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
    'END:STANDARD',
    'END:VTIMEZONE',
  ]);
});
test('time zones: last Sunday rules, the southern half of the world, and half-hour offsets', () => {
  const rules = zone => zonePart(file(zone)).filter(l => /^(RRULE|TZOFFSETTO)/.test(l));
  assert.deepEqual(rules('Europe/London'), [
    'TZOFFSETTO:+0100', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
    'TZOFFSETTO:+0000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  ]); // prettier-ignore
  assert.deepEqual(rules('Australia/Sydney'), [
    'TZOFFSETTO:+1000', 'RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU',
    'TZOFFSETTO:+1100', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU',
  ]); // prettier-ignore
  assert.deepEqual(rules('Asia/Kolkata'), ['TZOFFSETTO:+0530']);
  assert.deepEqual(
    rules('America/St_Johns').filter(l => /^TZ/.test(l)),
    ['TZOFFSETTO:-0230', 'TZOFFSETTO:-0330'],
  );
});
test('time zones: a fourth Sunday that is often the last one stays a fourth Sunday', () => {
  // Made up: summer time from the first Sunday of April to the 4th of September, which is the last one until 2028 but not in 2029.
  const sunday = (y, month, nth) =>
    Date.UTC(y, month, 1 + ((7 - new Date(Date.UTC(y, month, 1)).getUTCDay()) % 7) + 7 * (nth - 1), 1);
  const offsetAt = ms => {
    const y = new Date(ms).getUTCFullYear();
    return ms >= sunday(y, 3, 1) && ms < sunday(y, 8, 4) ? 60 : 0;
  };
  assert.ok(zonePart(file('Made/Up', { offsetAt })).includes('RRULE:FREQ=YEARLY;BYMONTH=9;BYDAY=4SU'));
});
test('time zones: clock changes with no yearly rule are listed one by one', () => {
  // Made up: an hour back for 30 days, starting 11 days earlier each year, as clocks tied to Ramadan do.
  const offsetAt = ms => {
    const y = new Date(ms).getUTCFullYear(),
      from = Date.UTC(y, 5, 30, 2) - (y - 2020) * 11 * 864e5;
    return ms >= from && ms < from + 30 * 864e5 ? 0 : 60;
  };
  const part = zonePart(file('Made/Up', { offsetAt }));
  assert.equal(
    part.some(l => l.startsWith('RRULE')),
    false,
  );
  assert.deepEqual(part.slice(2, 12), [
    'BEGIN:STANDARD', 'DTSTART:20250506T030000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0000', 'END:STANDARD',
    'BEGIN:DAYLIGHT', 'DTSTART:20250605T020000', 'TZOFFSETFROM:+0000', 'TZOFFSETTO:+0100', 'END:DAYLIGHT',
  ]); // prettier-ignore
  for (const kind of ['STANDARD', 'DAYLIGHT']) assert.equal(part.filter(l => l === `BEGIN:${kind}`).length, 5);
});

test('no line is longer than calendar files allow', () => {
  for (const zone of [null, 'America/Argentina/ComodRivadavia', 'Africa/Casablanca'])
    for (const l of lines(file(zone, { days: DAYS.map(d => d.code) }))) assert.ok(l.length <= 75, l);
});

test('spreadDays: training days for a number of sessions a week', () => {
  assert.deepEqual(spreadDays(3), ['MO', 'WE', 'FR']);
  assert.deepEqual(spreadDays(4), ['MO', 'TU', 'TH', 'FR']);
  for (let n = 1; n <= 7; n++) assert.equal(new Set(spreadDays(n)).size, n);
  assert.equal(spreadDays(12).length, 7);
  assert.equal(spreadDays(0.5).length, 1);
  assert.equal(spreadDays(3.4).length, 3);
});

test('the site has a file for every choice of days and time', () => {
  const files = allCalendarFiles('2026-12-21', Date.UTC(2026, 11, 21)),
    paths = new Set(files.map(f => f.path));
  assert.equal(files.length, 127 * TIMES.length);
  assert.equal(paths.size, files.length);
  assert.ok(paths.has(calendarPath(['FR', 'MO'], '18:00')));
  assert.equal(calendarPath(['FR', 'MO'], '18:00'), 'calendar/mo-fr-1800.ics');
  const one = files.find(f => f.path === 'calendar/mo-fr-1800.ics').text;
  assert.match(one, /DTSTART:20261221T180000\r\n/); // no time zone: 18:00 wherever the phone is
  assert.equal(one.includes('TZID'), false);
  assert.ok(TIMES.includes('06:30') && TIMES.includes('18:00') && TIMES.every(t => /^\d\d:(00|30)$/.test(t)));
});
