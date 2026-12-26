import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exInfo, score, bestSet, series, fmtVal, valLabel, fmtLoad, fmtSets } from '../../src/core/strength.js';

const BAR = 20;
const ex = {
  Bench: { muscle: 'Chest', type: 'barbell', also: ['Triceps'] },
  Row: { muscle: 'Back', type: 'plates' },
  Curl: { muscle: 'Biceps', type: 'kg', inc: 1 },
  Dip: { muscle: 'Triceps', type: 'bw' },
  Plank: { muscle: 'Abs', type: 'time' },
};

test('exInfo: muscle, helper muscles, type and weight step; unknown exercises are Other, in kg', () => {
  assert.deepEqual(exInfo(ex, 'Bench'), { muscle: 'Chest', type: 'barbell', inc: 2.5, also: ['Triceps'] });
  assert.deepEqual(exInfo(ex, 'Row'), { muscle: 'Back', type: 'plates', inc: 1, also: [] });
  assert.deepEqual(exInfo(ex, 'Curl'), { muscle: 'Biceps', type: 'kg', inc: 1, also: [] }); // own step
  assert.deepEqual(exInfo(ex, 'Plank'), { muscle: 'Abs', type: 'time', inc: 0, also: [] });
  assert.deepEqual(exInfo(ex, 'Nope'), { muscle: 'Other', type: 'kg', inc: 2.5, also: [] });
});

test('score: estimated 1-rep max for loads, reps for bodyweight, seconds for holds', () => {
  for (const [type, w, r, out] of [
    ['barbell', 30, 6, 80 * 1.2], // 2 × 30 + 20 kg bar, Epley: × (1 + 6/30)
    ['kg', 30, 9, 30 * 1.3],
    ['plates', 8, 12, 8 * 1.4],
    ['kg', 30, 20, 30 * 1.4], // reps over 12 count as 12
    ['kg', 0, 10, 0], // no load, no score
    ['bw', 10, 8, 8], // added weight doesn't change the score
    ['time', 0, 60, 60],
  ])
    assert.ok(Math.abs(score({ type }, w, r, BAR) - out) < 1e-9, `${type} ${w}×${r}`);
});

test('bestSet: the highest-scoring set, or null when nothing scores', () => {
  assert.deepEqual(
    bestSet(
      { type: 'kg' },
      [
        [30, 8],
        [32.5, 6],
        [30, 7],
      ],
      BAR,
    ),
    { v: 32.5 * 1.2, w: 32.5, r: 6 },
  );
  assert.deepEqual(
    bestSet(
      { type: 'kg' },
      [
        [30, 10],
        [32.5, 6],
      ],
      BAR,
    ),
    { v: 30 * (1 + 10 / 30), w: 30, r: 10 },
  );
  assert.equal(bestSet({ type: 'kg' }, [[0, 8]], BAR), null);
  assert.equal(bestSet({ type: 'kg' }, [], BAR), null);
  assert.deepEqual(
    bestSet(
      { type: 'bw' },
      [
        [0, 8],
        [0, 10],
      ],
      BAR,
    ),
    { v: 10, w: 0, r: 10 },
  ); // first best wins ties
});

test('series: the best set of each session, skipping sessions where nothing scores', () => {
  const hist = [
    { date: '2026-01-05', sets: [[30, 8]] },
    { date: '2026-01-08', sets: [[0, 8]] },
    {
      date: '2026-01-12',
      sets: [
        [30, 9],
        [30, 8],
      ],
      est: true,
    },
  ];
  assert.deepEqual(series(hist, { type: 'kg' }, BAR), [
    { date: '2026-01-05', est: undefined, v: 30 * (1 + 8 / 30), w: 30, r: 8 },
    { date: '2026-01-12', est: true, v: 30 * 1.3, w: 30, r: 9 },
  ]);
  assert.deepEqual(series([], { type: 'kg' }, BAR), []);
});

test('fmtVal and valLabel: a score with its unit and what it means', () => {
  assert.equal(fmtVal({ type: 'barbell' }, 96.4), '96 kg');
  assert.equal(fmtVal({ type: 'plates' }, 11.2), '11.2 pl');
  assert.equal(fmtVal({ type: 'bw' }, 12), '12 reps');
  assert.equal(fmtVal({ type: 'time' }, 59.6), '60 s');
  assert.equal(valLabel({ type: 'kg' }), 'est. 1-rep max');
  assert.equal(valLabel({ type: 'bw' }), 'best set');
  assert.equal(valLabel({ type: 'time' }), 'best hold');
});

test('fmtLoad: one set as text; barbell shows the total with the bar', () => {
  assert.equal(fmtLoad({ type: 'barbell' }, 30, 6, BAR), '80 kg × 6');
  assert.equal(fmtLoad({ type: 'barbell' }, 31.25, 6, BAR), '82.5 kg × 6');
  assert.equal(fmtLoad({ type: 'kg' }, 30, 8, BAR), '30 kg × 8');
  assert.equal(fmtLoad({ type: 'plates' }, 7, 10, BAR), '7 plates × 10');
  assert.equal(fmtLoad({ type: 'bw' }, 0, 8, BAR), '8 reps');
  assert.equal(fmtLoad({ type: 'bw' }, 10, 8, BAR), '8 reps +10 kg');
  assert.equal(fmtLoad({ type: 'time' }, 0, 45, BAR), '45 s');
});

test('fmtSets: a session as logged', () => {
  assert.equal(
    fmtSets({ type: 'kg' }, [
      [30, 8],
      [30, 7],
    ]),
    '30×8, 30×7',
  );
  assert.equal(
    fmtSets({ type: 'bw' }, [
      [0, 8],
      [5, 6],
    ]),
    '8, 5×6',
  );
  assert.equal(
    fmtSets({ type: 'time' }, [
      [0, 45],
      [0, 50],
    ]),
    '45s, 50s',
  );
});
