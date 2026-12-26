import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  restSeconds,
  restLeft,
  restOf,
  addRest,
  clockText,
  minutesIn,
  isUnderway,
  tickSet,
} from '../../src/core/rest.js';

const T = 1_800_000_000_000;
const sec = n => n * 1000,
  min = n => n * 60_000;

test('restSeconds: by the top of the rep range', () => {
  const want = { 1: 180, 6: 180, 7: 150, 8: 150, 10: 150, 11: 120, 12: 120, 13: 90, 15: 90, 20: 90, 90: 90 };
  for (const [top, s] of Object.entries(want)) assert.equal(restSeconds(+top), s, `top ${top}`);
});

test('restLeft: whole seconds left, worked out from when the rest began', () => {
  const rest = { from: T, secs: 180 };
  assert.equal(restLeft(rest, T), 180);
  assert.equal(restLeft(rest, T + 1), 180); // shows 3:00 for its whole first second
  assert.equal(restLeft(rest, T + sec(1)), 179);
  assert.equal(restLeft(rest, T + sec(60)), 120);
  assert.equal(restLeft(rest, T + sec(180)), 0);
  assert.equal(restLeft(rest, T + sec(200)), -20);
  assert.equal(restLeft(rest, T - min(60)), 180); // the phone's clock was set back
});

test('addRest: 30 seconds more, or 30 seconds from now when the rest is over', () => {
  const rest = { from: T, secs: 90 };
  assert.equal(restLeft(addRest(rest, T + sec(60)), T + sec(60)), 60);
  assert.equal(restLeft(addRest(rest, T + sec(90)), T + sec(90)), 30);
  assert.equal(restLeft(addRest(rest, T + sec(200)), T + sec(200)), 30);
  assert.deepEqual(rest, { from: T, secs: 90 });
});

test('clockText', () => {
  const want = [[180, '3:00'], [179, '2:59'], [65, '1:05'], [9, '0:09'], [0, '0:00'], [-20, '0:00'], [600, '10:00']]; // prettier-ignore
  for (const [s, text] of want) assert.equal(clockText(s), text);
});

const draft = (...done) => ({
  made: '2026-12-21',
  date: '2026-12-21',
  name: 'A',
  items: [
    { ex: 'Squat', min: 4, max: 6, note: '', sets: done.slice(0, 2).map(x => ({ w: 40, r: 5, done: x })) },
    { ex: 'Curl', min: 10, max: 15, note: '', sets: done.slice(2).map(x => ({ w: 10, r: 12, done: x })) },
  ],
});
/** Ticks or unticks set s of exercise i. */
const tap = (d, i, s, now) => {
  d.items[i].sets[s].done = !d.items[i].sets[s].done;
  tickSet(d, i, s, now);
  return d;
};

test('tickSet: the first tick starts the workout, each one a rest by its rep range', () => {
  const d = tap(draft(false, false, false), 0, 0, T);
  assert.equal(d.started, T);
  assert.deepEqual(d.rest, { from: T, secs: 180 });
  tap(d, 1, 0, T + min(5));
  assert.equal(d.started, T);
  assert.deepEqual(d.rest, { from: T + min(5), secs: 90 });
});
test('tickSet: no rest after the last set of the workout', () => {
  const d = tap(draft(true, true, false), 1, 0, T);
  assert.equal('rest' in d, false);
  assert.equal(d.started, T);
});
test('tickSet: unticking stops the rest, and with nothing ticked the workout has not started', () => {
  const d = tap(tap(draft(false, false, false), 0, 0, T), 0, 1, T + min(3));
  tap(d, 0, 1, T + min(4));
  assert.equal('rest' in d, false);
  assert.equal(d.started, T);
  tap(d, 0, 0, T + min(5));
  assert.equal('started' in d, false);
});
test('tickSet: nothing is timed for a past session or one dated by hand', () => {
  for (const extra of [{ editId: 's1' }, { dateSet: true }]) {
    const d = tap({ ...draft(false, false, false), ...extra }, 0, 0, T);
    assert.deepEqual(['started' in d, 'rest' in d], [false, false]);
  }
});

test('restOf: the rest while it runs and for 5 minutes after, only for a workout being done now', () => {
  const rest = { from: T, secs: 90 },
    d = { ...draft(true, false, false), rest };
  assert.equal(restOf(d, T), rest);
  assert.equal(restOf(d, T + sec(90) + min(5)), rest);
  assert.equal(restOf(d, T + sec(91) + min(5)), null);
  assert.equal(restOf({ ...d, dateSet: true }, T), null);
  assert.equal(restOf({ ...d, editId: 's1' }, T), null);
  assert.equal(restOf(draft(true, false, false), T), null);
  assert.equal(restOf(null, T), null);
});
test('tickSet: minutes start again when the earlier ticks were removed or are from long ago', () => {
  const removed = { ...draft(false, false, false), started: T - min(20) };
  assert.equal(tap(removed, 0, 0, T).started, T);
  const old = { ...draft(true, false, false), started: T - min(24 * 60) };
  assert.equal(tap(old, 0, 1, T).started, T);
});

test('minutesIn, isUnderway: whole minutes since the first tick, for up to 6 hours', () => {
  const d = { ...draft(true, false, false), started: T };
  assert.equal(minutesIn(d, T + sec(59)), 0);
  assert.equal(minutesIn(d, T + min(23) + sec(30)), 23);
  assert.equal(isUnderway(d, T + min(23)), true);
  assert.equal(minutesIn(d, T + min(360)), null); // left open since then
  assert.equal(isUnderway(d, T + min(360)), false);
  assert.equal(minutesIn(d, T - min(5)), 0); // the phone's clock was set back
  assert.equal(minutesIn(draft(false, false, false), T), null);
  assert.equal(isUnderway(null, T), false);
  assert.equal(minutesIn({ ...d, editId: 's1' }, T), null);
  assert.equal(minutesIn({ ...d, dateSet: true }, T), null);
});
