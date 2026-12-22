// A time zone with daylight saving, so the tests cross a clock change. Each test file runs in its own process.
process.env.TZ = 'Europe/London';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MON, pad, iso, toDate, dayDiff, addDays, weekStart, formatDay } from '../../src/core/dates.js';

test('pad: two digits', () => {
  assert.equal(pad(3), '03');
  assert.equal(pad(12), '12');
});

test('iso: the local calendar day, even late in the evening', () => {
  assert.equal(iso(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(iso(new Date(2026, 5, 30, 23, 59)), '2026-06-30');
  assert.equal(iso(new Date(2026, 6, 1, 0, 30)), '2026-07-01');       // toISOString() would give 2026-06-30: it's 23:30 UTC
});

test('toDate: local midnight of that day', () => {
  const d = toDate('2026-03-29');
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()], [2026, 2, 29, 0]);
});

test('dayDiff: whole days, across month ends, years and clock changes', () => {
  for (const [a, b, n] of [
    ['2026-01-01', '2026-01-01', 0],
    ['2026-01-31', '2026-02-01', 1],
    ['2026-02-01', '2026-01-31', -1],
    ['2025-12-31', '2026-01-01', 1],
    ['2026-03-28', '2026-03-30', 2],      // clocks go forward on 29 March
    ['2026-10-24', '2026-10-26', 2],      // and back on 25 October
    ['2024-02-28', '2024-03-01', 2],      // leap year
  ]) assert.equal(dayDiff(a, b), n, `${a} → ${b}`);
});

test('addDays: forwards and back, across month ends and clock changes', () => {
  for (const [s, n, out] of [
    ['2026-01-31', 1, '2026-02-01'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2026-03-28', 1, '2026-03-29'],
    ['2026-03-29', 1, '2026-03-30'],
    ['2026-10-25', -1, '2026-10-24'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-06-15', 0, '2026-06-15'],
  ]) assert.equal(addDays(s, n), out, `${s} + ${n}`);
});

test('weekStart: the Monday of that week; a Sunday belongs to the week before', () => {
  for (const [s, out] of [
    ['2026-12-21', '2026-12-21'],          // Monday
    ['2026-12-23', '2026-12-21'],          // Wednesday
    ['2026-12-27', '2026-12-21'],          // Sunday
    ['2026-01-01', '2025-12-29'],          // Thursday, week starts in the year before
  ]) assert.equal(weekStart(s), out, s);
});

test('formatDay: day and month, with the year when it is not this year or when asked', () => {
  assert.equal(formatDay('2026-03-05', 2026), '5 Mar');
  assert.equal(formatDay('2025-12-31', 2026), '31 Dec 2025');
  assert.equal(formatDay('2026-03-05', 2026, true), '5 Mar 2026');
  assert.equal(MON.length, 12);
});
