import { test } from 'node:test';
import assert from 'node:assert/strict';
import { num, clamp, roundTo, clone } from '../../src/core/numbers.js';

test('num: rounds to 2 decimals and reads numeric strings', () => {
  assert.equal(num(0.1 + 0.2), 0.3);
  assert.equal(num('62.5'), 62.5);
  assert.equal(num(2.555), 2.56);
  assert.equal(num(80), 80);
});

test('clamp: keeps a number within bounds', () => {
  assert.equal(clamp(5, 6, 10), 6);
  assert.equal(clamp(12, 6, 10), 10);
  assert.equal(clamp(8, 6, 10), 8);
});

test('roundTo: nearest step; a step of 0 only rounds to 2 decimals', () => {
  for (const [x, inc, out] of [
    [72, 2.5, 72.5],
    [71, 2.5, 70],
    [71.25, 2.5, 72.5],      // halves round up
    [7.4, 1, 7],
    [55.5, 1.25, 55],         // per-exercise step
    [12.345, 0, 12.35],
  ]) assert.equal(roundTo(x, inc), out, `${x} by ${inc}`);
});

test('clone: a deep copy', () => {
  const a = { x: [1, { y: 2 }] }, b = clone(a);
  assert.deepEqual(b, a);
  b.x[1].y = 3;
  assert.equal(a.x[1].y, 2);
});
