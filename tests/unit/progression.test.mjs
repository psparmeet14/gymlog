import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  targetFor,
  warmup,
  stepOffer,
  easeDraft,
  easeItem,
  fullDraft,
  daysOff,
  draftItem,
  nextPlan,
  makeDraft,
  doneCount,
  isStaleDraft,
} from '../../src/core/progression.js';
import { indexSessions } from '../../src/core/analysis.js';
import { fresh } from '../../src/core/defaults.js';

const KG = { type: 'kg', inc: 2.5 },
  BARBELL = { type: 'barbell', inc: 2.5 },
  PLATES = { type: 'plates', inc: 1 };
const BW = { type: 'bw', inc: 2.5 },
  TIME = { type: 'time', inc: 0 };
const item = (sets, min, max) => ({ sets, min, max });
const last = (...sets) => [{ date: '2026-12-01', sets }];

/* Each case: what the plan asks, how the exercise is logged, what was done last time, days since the last session, and the target. */
const CASES = [
  [
    'first time with a load: the person picks the weight',
    item(3, 8, 12),
    KG,
    [],
    0,
    { w: null, reps: [8, 8, 8], note: 'First time: pick a weight you could do 12 times.' },
  ],
  ['first time on a bodyweight exercise', item(3, 5, 10), BW, [], 0, { w: 0, reps: [5, 5, 5], note: 'First time.' }],
  ['first time on a hold', item(2, 45, 90), TIME, [], 0, { w: 0, reps: [45, 45], note: 'First time.' }],
  [
    'straight sets below the top: one more rep on the first set short of it',
    item(3, 8, 12),
    KG,
    last([30, 10], [30, 9], [30, 9]),
    2,
    { w: 30, reps: [11, 9, 9], note: 'Same weight, one more rep.' },
  ],
  [
    'the rep goes to the first set below the top',
    item(3, 8, 12),
    KG,
    last([30, 12], [30, 12], [30, 10]),
    2,
    { w: 30, reps: [12, 12, 11], note: 'Same weight, one more rep.' },
  ],
  [
    'every set at the top: weight goes up, reps back to the bottom',
    item(3, 8, 12),
    KG,
    last([30, 12], [30, 12], [30, 12]),
    2,
    { w: 32.5, reps: [8, 8, 8], note: 'Every set reached 12. Weight goes up.' },
  ],
  [
    'barbell weight is per side and goes up by the step',
    item(3, 6, 10),
    BARBELL,
    last([30, 10], [30, 10], [30, 11]),
    3,
    { w: 32.5, reps: [6, 6, 6], note: 'Every set reached 10. Weight goes up.' },
  ],
  [
    'plates go up one at a time',
    item(3, 8, 12),
    PLATES,
    last([7, 12], [7, 12], [7, 12]),
    3,
    { w: 8, reps: [8, 8, 8], note: 'Every set reached 12. Weight goes up.' },
  ],
  [
    "an exercise's own step",
    item(2, 10, 15),
    { type: 'kg', inc: 1 },
    last([8, 15], [8, 15]),
    3,
    { w: 9, reps: [10, 10], note: 'Every set reached 15. Weight goes up.' },
  ],
  [
    'bodyweight at the top adds load',
    item(3, 5, 10),
    BW,
    last([0, 10], [0, 10], [0, 10]),
    3,
    { w: 2.5, reps: [5, 5, 5], note: 'Every set reached 10. Weight goes up.' },
  ],
  [
    'a hold goes up in steps of 5 seconds',
    item(2, 45, 90),
    TIME,
    last([0, 60], [0, 50]),
    3,
    { w: 0, reps: [65, 50], note: 'Hold 5 seconds longer.' },
  ],
  [
    'a hold near the top stops at the top, and the note says how much is left',
    item(2, 45, 90),
    TIME,
    last([0, 90], [0, 88]),
    3,
    { w: 0, reps: [90, 90], note: 'Hold 2 seconds longer.' },
  ],
  [
    'one second short of the top of a hold',
    item(1, 45, 90),
    TIME,
    last([0, 89]),
    3,
    { w: 0, reps: [90], note: 'Hold 1 second longer.' },
  ],
  [
    'a hold with an extra set today: the new set starts at the bottom',
    item(3, 45, 90),
    TIME,
    last([0, 60], [0, 60]),
    3,
    { w: 0, reps: [65, 60, 45], note: 'Hold 5 seconds longer.' },
  ],
  [
    'bodyweight: one more rep',
    item(3, 5, 10),
    BW,
    last([0, 8], [0, 7], [0, 6]),
    3,
    { w: 0, reps: [9, 7, 6], note: 'One more rep.' },
  ],
  [
    'a hold at the top: nothing to add, so make it harder',
    item(2, 45, 90),
    TIME,
    last([0, 90], [0, 95]),
    3,
    { w: 0, reps: [90, 95], note: 'Top of the range. Make it harder.' },
  ],
  [
    'a hold at the top with an extra set today',
    item(3, 45, 90),
    TIME,
    last([0, 90], [0, 90]),
    3,
    { w: 0, reps: [90, 90, 45], note: '1 more set than last time.' },
  ],
  [
    'a hold at the top with two extra sets today',
    item(3, 45, 90),
    TIME,
    last([0, 90]),
    3,
    { w: 0, reps: [90, 45, 45], note: '2 more sets than last time.' },
  ],
  [
    'extra sets beyond the plan are ignored',
    item(2, 8, 12),
    KG,
    last([30, 12], [30, 12], [30, 6]),
    2,
    { w: 32.5, reps: [8, 8], note: 'Every set reached 12. Weight goes up.' },
  ],
  [
    'ramped last time: the heaviest weight done for the bottom of the range, reps stepping down',
    item(3, 6, 10),
    KG,
    last([60, 8], [70, 5], [80, 3]),
    2,
    { w: 60, reps: [8, 7, 6], note: 'Same weight on every set from now on.' },
  ],
  [
    'ramped: reps above the top count as the top',
    item(3, 6, 10),
    KG,
    last([50, 14], [60, 4]),
    2,
    { w: 50, reps: [10, 9, 8], note: 'Same weight on every set from now on.' },
  ],
  [
    'ramped and nothing reached the bottom: 90% of the heaviest, rounded to the step',
    item(3, 8, 12),
    KG,
    last([40, 5], [35, 6]),
    2,
    { w: 35, reps: [8, 8, 8], note: 'Same weight on every set from now on.' },
  ],
  [
    'ramped bodyweight',
    item(3, 5, 10),
    BW,
    last([10, 6], [0, 9]),
    2,
    { w: 10, reps: [6, 5, 5], note: 'Same reps or better on every set.' },
  ],
  [
    'one weight but fewer sets than today: the sets done go up, the extra set starts at the bottom',
    item(3, 8, 12),
    PLATES,
    last([6, 10], [6, 10]),
    2,
    { w: 6, reps: [11, 10, 8], note: 'Same weight, one more rep.' },
  ],
  [
    'one weight, fewer sets, the first already at the top: the rep goes to the next one',
    item(4, 8, 12),
    PLATES,
    last([6, 12], [6, 11]),
    2,
    { w: 6, reps: [12, 12, 8, 8], note: 'Same weight, one more rep.' },
  ],
  [
    'one weight, fewer sets, all at the top: weight goes up on every set',
    item(3, 8, 12),
    KG,
    last([30, 12], [30, 12]),
    2,
    { w: 32.5, reps: [8, 8, 8], note: 'Every set reached 12. Weight goes up.' },
  ],
  [
    'one set last time, at one weight, is not a ramp',
    item(3, 6, 10),
    BARBELL,
    last([40, 7]),
    2,
    { w: 40, reps: [8, 6, 6], note: 'Same weight, one more rep.' },
  ],
  [
    'a lighter first set still counts as ramped when the top weight has fewer sets than planned',
    item(3, 6, 10),
    KG,
    last([50, 8], [60, 8], [60, 7]),
    2,
    { w: 60, reps: [8, 7, 6], note: 'Same weight on every set from now on.' },
  ],
  [
    'a warm-up and then all the planned sets at one weight are straight sets',
    item(3, 6, 10),
    KG,
    last([40, 10], [60, 8], [60, 8], [60, 7]),
    2,
    { w: 60, reps: [9, 8, 7], note: 'Same weight, one more rep.' },
  ],
  [
    'only the last session counts',
    item(2, 8, 12),
    KG,
    [
      {
        date: '2026-11-01',
        sets: [
          [40, 12],
          [40, 12],
        ],
      },
      {
        date: '2026-12-01',
        sets: [
          [30, 9],
          [30, 9],
        ],
      },
    ],
    2,
    { w: 30, reps: [10, 9], note: 'Same weight, one more rep.' },
  ],
  [
    'back after more than two weeks: about 90%, rounded, reps at the bottom',
    item(3, 8, 12),
    KG,
    last([30, 10], [30, 9], [30, 9]),
    15,
    { w: 27.5, reps: [8, 8, 8], note: 'Back after 15 days: about 90% to start.' },
  ],
  [
    'exactly two weeks off changes nothing',
    item(3, 8, 12),
    KG,
    last([30, 10], [30, 9], [30, 9]),
    14,
    { w: 30, reps: [11, 9, 9], note: 'Same weight, one more rep.' },
  ],
  [
    'the 90% comes after a weight increase',
    item(2, 8, 12),
    KG,
    last([30, 12], [30, 12]),
    30,
    { w: 30, reps: [8, 8], note: 'Back after 30 days: about 90% to start.' },
  ],
  [
    "a long break doesn't reduce bodyweight or holds",
    item(3, 5, 10),
    BW,
    last([0, 8], [0, 8], [0, 8]),
    40,
    { w: 0, reps: [9, 8, 8], note: 'One more rep.' },
  ],
];

for (const [name, it, info, history, off, want] of CASES) {
  test(`targetFor: ${name}`, () => assert.deepEqual(targetFor(it, info, history, off), want));
}

test('targetFor: days off defaults to 0', () => {
  assert.deepEqual(targetFor(item(1, 8, 12), KG, last([30, 9])), {
    w: 30,
    reps: [10],
    note: 'Same weight, one more rep.',
  });
});

/* ---------- a small log ---------- */
const exercises = {
  Squat: { muscle: 'Quads', type: 'barbell' },
  Curl: { muscle: 'Hamstrings & glutes', type: 'plates' },
};
const plan = [
  { name: 'Lower 1', items: [{ ex: 'Squat', sets: 2, min: 6, max: 10 }] },
  {
    name: 'Lower 2',
    items: [
      { ex: 'Curl', sets: 2, min: 8, max: 12 },
      { ex: 'Squat', sets: 1, min: 6, max: 10 },
    ],
  },
];
const sessions = [
  {
    id: 'a',
    date: '2026-12-10',
    name: 'Lower 1',
    entries: [
      {
        ex: 'Squat',
        sets: [
          [40, 8],
          [40, 7],
        ],
      },
    ],
  },
  {
    id: 'b',
    date: '2026-12-03',
    name: 'Lower 2',
    entries: [
      {
        ex: 'Curl',
        sets: [
          [6, 12],
          [6, 12],
        ],
      },
    ],
  },
];

/* ---------- "Add weight when: the first set reaches the top" ---------- */
/** Sessions of one exercise, oldest first: each is a list of [weight, reps]. */
const past = (...all) => all.map((sets, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, sets }));
const FIRST = [
  ['nothing logged: the same as the other setting', item(3, 4, 6), KG, [],
    { w: null, reps: [4, 4, 4], note: 'First time: pick a weight you could do 6 times.' }],
  ['first set below the top: one more rep on it', item(3, 4, 6), KG, past([[40, 5], [40, 5], [40, 4]]),
    { w: 40, reps: [6, 5, 4], note: 'Same weight, one more rep.' }],
  ['a later set at the top is not enough', item(3, 4, 6), KG, past([[40, 5], [40, 6], [40, 6]]),
    { w: 40, reps: [6, 6, 6], note: 'Same weight, one more rep.' }],
  ['first set at the top: next session starts a step up, at the bottom of the range', item(3, 4, 6), KG, past([[40, 6], [40, 5], [40, 4]]),
    { w: 42.5, reps: [4, 4, 4], note: 'First set reached 6. Weight goes up.' }],
  ['the step was taken for the other sets: next session starts there, at the bottom of the range', item(3, 4, 6), KG, past([[40, 5], [40, 5], [40, 5]], [[40, 6], [42.5, 5], [42.5, 4]]),
    { w: 42.5, reps: [4, 4, 4], note: 'Carry on at the new weight.' }],
  ['the same on the very first session', item(3, 4, 6), KG, past([[40, 6], [42.5, 5], [42.5, 4]]),
    { w: 42.5, reps: [4, 4, 4], note: 'Carry on at the new weight.' }],
  ['a session that started at the new weight: one more rep', item(3, 4, 6), KG, past([[40, 6], [40, 6], [40, 5]], [[42.5, 4], [42.5, 4], [42.5, 4]]),
    { w: 42.5, reps: [5, 4, 4], note: 'Same weight, one more rep.' }],
  ['missed reps at the new weight, next session: back to the previous weight', item(3, 4, 6), KG, past([[40, 6], [40, 5], [40, 5]], [[42.5, 3], [42.5, 3], [42.5, 2]]),
    { w: 40, reps: [6, 6, 4], note: 'Too heavy last time, so back a step. It goes up again after 2 sets of 6.' }],
  ['missed reps at the new weight, same session: back to the previous weight', item(3, 4, 6), KG, past([[40, 5], [40, 5], [40, 5]], [[40, 6], [42.5, 3], [42.5, 3]]),
    { w: 40, reps: [6, 6, 4], note: 'Too heavy last time, so back a step. It goes up again after 2 sets of 6.' }],
  ['missed reps at the new weight on the very first session', item(3, 4, 6), KG, past([[40, 6], [42.5, 3], [42.5, 3]]),
    { w: 40, reps: [6, 6, 4], note: 'Too heavy last time, so back a step. It goes up again after 2 sets of 6.' }],
  ['only the first set at the new weight counts as a miss', item(3, 4, 6), KG, past([[40, 6], [40, 6], [40, 5]], [[42.5, 4], [42.5, 3], [42.5, 2]]),
    { w: 42.5, reps: [5, 3, 2], note: 'Same weight, one more rep.' }],
  ['after a miss, one set at the top is not enough', item(3, 4, 6), KG, past([[40, 6]], [[42.5, 3]], [[40, 6], [40, 5], [40, 4]]),
    { w: 40, reps: [6, 6, 4], note: 'Same weight, one more rep. It goes up after 2 sets of 6.' }],
  ['after a miss, any two sets at the top are', item(3, 4, 6), KG, past([[40, 6]], [[42.5, 3]], [[40, 6], [40, 5], [40, 6]]),
    { w: 42.5, reps: [4, 4, 4], note: 'Two sets reached 6. Weight goes up.' }],
  ['after a miss, the wait lasts until it is met', item(3, 4, 6), KG, past([[40, 6]], [[42.5, 3]], [[40, 6], [40, 4], [40, 4]], [[40, 6], [40, 5], [40, 4]]),
    { w: 40, reps: [6, 6, 4], note: 'Same weight, one more rep. It goes up after 2 sets of 6.' }],
  ['a second miss goes back again', item(3, 4, 6), KG, past([[40, 6]], [[42.5, 3]], [[40, 6], [40, 6]], [[42.5, 3], [42.5, 3]]),
    { w: 40, reps: [6, 6, 4], note: 'Too heavy last time, so back a step. It goes up again after 2 sets of 6.' }],
  ['once the new weight is held, one set at the top is enough again', item(3, 4, 6), KG, past([[40, 6]], [[42.5, 3]], [[40, 6], [40, 6]], [[42.5, 4], [42.5, 4]], [[42.5, 6], [42.5, 4]]),
    { w: 45, reps: [4, 4, 4], note: 'First set reached 6. Weight goes up.' }],
  ['after a miss, a lighter weight the person chose starts afresh', item(3, 4, 6), KG, past([[40, 6]], [[42.5, 3]], [[35, 6], [35, 5]]),
    { w: 37.5, reps: [4, 4, 4], note: 'First set reached 6. Weight goes up.' }],
  ['two steps up in one session, the second too heavy: back one step, not two', item(3, 4, 6), KG, past([[40, 5]], [[40, 6], [42.5, 6], [45, 3]]),
    { w: 42.5, reps: [6, 6, 4], note: 'Too heavy last time, so back a step. It goes up again after 2 sets of 6.' }],
  ['one planned set: two sets can never be done, so one is enough', item(1, 4, 6), KG, past([[40, 6]], [[42.5, 3]], [[40, 6]]),
    { w: 42.5, reps: [4], note: 'First set reached 6. Weight goes up.' }],
  ['a bad day at a weight held before is not a miss', item(3, 4, 6), KG, past([[40, 6]], [[42.5, 5]], [[42.5, 3], [42.5, 3]]),
    { w: 42.5, reps: [4, 3, 4], note: 'Same weight, one more rep.' }],
  ['the weight was lowered during a bad day: stay at the lighter one', item(3, 4, 6), KG, past([[40, 5]], [[40, 3], [37.5, 5], [37.5, 5]]),
    { w: 37.5, reps: [6, 5, 4], note: 'Too heavy last time, so back a step.' }],
  ['warm-up sets are not the first set', item(3, 4, 6), KG, past([[40, 5]], [[20, 10], [40, 5], [40, 5], [40, 5]]),
    { w: 40, reps: [6, 5, 5], note: 'Same weight, one more rep.' }],
  ['more sets today than last time: the extra ones start at the bottom', item(3, 4, 6), KG, past([[40, 5], [40, 4]]),
    { w: 40, reps: [6, 4, 4], note: 'Same weight, one more rep.' }],
  ['fewer sets today than last time', item(2, 4, 6), KG, past([[40, 5], [40, 5], [40, 5]]),
    { w: 40, reps: [6, 5], note: 'Same weight, one more rep.' }],
  ['the weight steps by the exercise, here a plate', item(2, 8, 12), PLATES, past([[9, 12], [9, 9]]),
    { w: 10, reps: [8, 8], note: 'First set reached 12. Weight goes up.' }],
  ['bodyweight: more reps, then added weight', item(3, 5, 10), BW, past([[0, 8], [0, 7], [0, 6]]),
    { w: 0, reps: [9, 7, 6], note: 'One more rep.' }],
  ['bodyweight at the top', item(3, 5, 10), BW, past([[0, 10], [0, 7], [0, 6]]),
    { w: 2.5, reps: [5, 5, 5], note: 'First set reached 10. Weight goes up.' }],
  ['a hold has no weight to add: the same as the other setting', item(2, 45, 90), TIME, past([[0, 90], [0, 60]]),
    { w: 0, reps: [90, 65], note: 'Hold 5 seconds longer.' }],
]; // prettier-ignore
for (const [name, it, info, history, want] of FIRST)
  test(`targetFor, first set: ${name}`, () => assert.deepEqual(targetFor(it, info, history, 2, 'first'), want));

test('targetFor, first set: the restart after a break is the same as with the other setting', () => {
  const t = targetFor(item(3, 4, 6), KG, past([[40, 6]]), 15, 'first');
  assert.deepEqual(t, { w: 37.5, reps: [4, 4, 4], note: 'Back after 15 days: about 90% to start.' });
});
test('targetFor: the same log under both settings', () => {
  const h = past([[40, 6], [40, 5], [40, 4]]); // prettier-ignore
  assert.equal(targetFor(item(3, 4, 6), KG, h, 2).w, 40);
  assert.equal(targetFor(item(3, 4, 6), KG, h, 2, 'all').w, 40);
  assert.equal(targetFor(item(3, 4, 6), KG, h, 2, 'first').w, 42.5);
});

/** Today's exercise, 4 to 6 reps; a set is [weight, reps, ticked]. */
const doing = (...sets) => ({
  ex: 'X',
  min: 4,
  max: 6,
  note: '',
  sets: sets.map(([w, r, done = false]) => ({ w, r, done })),
});
const OFFERS = [
  ['the first set reached the top', doing([40, 6, true], [40, 5], [40, 4]), 42.5],
  ['more than the top counts too', doing([40, 8, true], [40, 5]), 42.5],
  ['not ticked yet', doing([40, 6], [40, 5]), null],
  ['below the top', doing([40, 5, true], [40, 5]), null],
  ['only a later set reached it', doing([40, 5, true], [40, 6, true], [40, 4]), null],
  ['no sets left', doing([40, 6, true], [40, 5, true]), null],
  ['the other sets already have another weight', doing([40, 6, true], [42.5, 4], [42.5, 4]), null],
  ['no weight entered', doing([null, 6, true], [null, 5]), null],
  ['no sets at all', doing(), null],
]; // prettier-ignore
for (const [name, it, want] of OFFERS)
  test(`stepOffer: ${name}`, () => assert.equal(stepOffer(it, KG, past([[40, 5]]), 'first'), want));
test('stepOffer: only with that setting, and only where there is a weight to add', () => {
  const it = doing([40, 6, true], [40, 5]);
  assert.equal(stepOffer(it, KG, [], 'all'), null);
  assert.equal(stepOffer(it, TIME, [], 'first'), null);
  assert.equal(stepOffer(it, KG, [], 'first'), 42.5);
});
test('stepOffer: after going back a step it takes two sets at the top', () => {
  const missed = past([[40, 6]], [[42.5, 3]]);
  assert.equal(stepOffer(doing([40, 6, true], [40, 6], [40, 4]), KG, missed, 'first'), null);
  assert.equal(stepOffer(doing([40, 6, true], [40, 6, true], [40, 4]), KG, missed, 'first'), 42.5);
  assert.equal(stepOffer(doing([40, 5, true], [40, 6, true], [40, 6, true], [40, 4]), KG, missed, 'first'), 42.5);
  // The wait belongs to the weight it was set for.
  assert.equal(stepOffer(doing([35, 6, true], [35, 6]), KG, missed, 'first'), 37.5);
});

/* ---------- easier workouts ---------- */
const set = (w, r, done = false) => ({ w, r, done });
test('easeItem: 2 sets at the same weight for half the top reps, and the normal sets kept aside', () => {
  const it = { ex: 'Squat', min: 6, max: 10, note: 'n', sets: [set(40, 9), set(40, 8), set(40, 7)] };
  const before = structuredClone(it);
  assert.deepEqual(easeItem(it), { ...it, sets: [set(40, 5), set(40, 5)], full: it.sets });
  assert.deepEqual(it, before);
  // 15 reps: 8, rounded up. One planned set stays one. A weight nobody picked yet stays empty.
  assert.deepEqual(easeItem({ ...it, max: 15, sets: [set(null, 10)] }).sets, [set(null, 8)]);
  assert.deepEqual(easeItem({ ...it, sets: [] }).sets, []);
});
test('easeItem: sets already ticked stay, whichever way it is switched', () => {
  const it = { ex: 'Squat', min: 6, max: 10, note: '', sets: [set(40, 9, true), set(40, 8), set(40, 7)] };
  const easy = easeItem(it);
  assert.deepEqual(easy.sets, [set(40, 9, true), set(40, 5)]);
  const three = { ...it, sets: it.sets.map(s => ({ ...s, done: true })) };
  assert.deepEqual(easeItem(three).sets, three.sets);
  easy.sets[1].done = true;
  const d = fullDraft({ made: 'x', date: 'x', name: 'A', easy: true, items: [easy] });
  assert.deepEqual(d.items[0].sets, [set(40, 9, true), set(40, 5, true), set(40, 7)]);
});
test('easeDraft, fullDraft: on and off again gives the same workout', () => {
  const d = makeDraft(plan[1], { exercises, index: indexSessions(sessions), today: '2026-12-12' });
  const easy = easeDraft(d);
  assert.equal(easy.easy, true);
  assert.deepEqual(easy.items.map(i => i.sets.map(s => [s.w, s.r])), [[[7, 6], [7, 6]], [[40, 5]]]); // prettier-ignore
  assert.deepEqual(fullDraft(easy), d);
  assert.deepEqual(fullDraft(d), d); // already normal
});

test('makeDraft: until Sunday, workouts after an easier one start easier too', () => {
  const easy = [...sessions, { ...sessions[0], id: 'e', date: '2026-12-14', easy: true }]; // a Monday
  const on = (today, ...force) => makeDraft(plan[0], { exercises, index: indexSessions(easy), today }, ...force);
  assert.equal(on('2026-12-16').easy, true);
  assert.equal(on('2026-12-20').easy, true); // Sunday
  assert.equal('easy' in on('2026-12-21'), false); // Monday
  assert.equal('easy' in on('2026-12-16', false), false); // chosen on Today
  assert.equal(on('2026-12-21', true).easy, true);
});

test("an easier session doesn't change the next normal target, under either setting", () => {
  const easy = { id: 'e', date: '2026-12-11', name: 'Lower 1', easy: true, entries: [{ ex: 'Squat', sets: [[40, 5], [40, 5]] }] }; // prettier-ignore
  for (const addWeight of ['all', 'first']) {
    const next = list =>
      draftItem(plan[0].items[0], { exercises, index: indexSessions(list), today: '2026-12-21', addWeight });
    assert.deepEqual(next([...sessions, easy]), next(sessions));
    assert.notDeepEqual(next([...sessions, { ...easy, easy: undefined }]), next(sessions));
  }
});
test('an easier session still counts for the rotation and for days since the last session', () => {
  const easy = indexSessions([...sessions, { ...sessions[1], id: 'e', date: '2026-12-15', easy: true }]);
  assert.equal(nextPlan(plan, easy.sorted), 0); // after Lower 2
  assert.equal(daysOff(easy, '2026-12-16'), 1);
});

test('draftItem: follows the progression setting', () => {
  const list = [{ ...sessions[0], entries: [{ ex: 'Squat', sets: [[40, 10], [40, 7]] }] }]; // prettier-ignore
  const ctx = { exercises, index: indexSessions(list), today: '2026-12-12' };
  assert.equal(draftItem(plan[0].items[0], ctx).sets[0].w, 40);
  assert.equal(draftItem(plan[0].items[0], { ...ctx, addWeight: 'first' }).sets[0].w, 42.5);
});

/* ---------- building today's workout ---------- */
test('daysOff: days since the last session, 0 with none', () => {
  assert.equal(daysOff(indexSessions(sessions), '2026-12-22'), 12);
  assert.equal(daysOff(indexSessions([]), '2026-12-22'), 0);
});

test('draftItem: the plan item with its sets filled from the target', () => {
  const ctx = { exercises, index: indexSessions(sessions), today: '2026-12-12' };
  assert.deepEqual(draftItem(plan[0].items[0], ctx), {
    ex: 'Squat',
    min: 6,
    max: 10,
    note: 'Same weight, one more rep.',
    sets: [
      { w: 40, r: 9, done: false },
      { w: 40, r: 7, done: false },
    ],
  });
  const later = { ...ctx, today: '2027-01-02' }; // 23 days off
  assert.equal(draftItem(plan[0].items[0], later).sets[0].w, 35);
});

test('leg curl in two workouts with different set counts: Lower body 1 builds on Lower body 2', () => {
  // Problem 6: 2 sets on Lower body 2, then 3 on Lower body 1 used to read as ramped sets, with falling reps.
  const { exercises, plan } = fresh();
  const sessions = [
    {
      id: 'lb2',
      date: '2026-12-10',
      name: 'Lower body 2',
      entries: [
        {
          ex: 'Leg curl',
          sets: [
            [6, 11],
            [6, 10],
          ],
        },
      ],
    },
  ];
  const ctx = { exercises, index: indexSessions(sessions), today: '2026-12-14' };
  const curl = makeDraft(
    plan.find(p => p.name === 'Lower body 1'),
    ctx,
  ).items.find(i => i.ex === 'Leg curl');
  assert.equal(curl.note, 'Same weight, one more rep.');
  assert.deepEqual(
    curl.sets.map(s => [s.w, s.r]),
    [
      [6, 12],
      [6, 10],
      [6, 8],
    ],
  );
});

test('nextPlan: the workout after the last one logged that is still in the plan', () => {
  const sorted = indexSessions(sessions).sorted;
  assert.equal(nextPlan(plan, sorted), 1); // last was Lower 1
  assert.equal(nextPlan(plan, sorted.slice(0, 1)), 0); // last was Lower 2: wraps round
  assert.equal(nextPlan(plan, [...sorted, { ...sorted[1], name: 'Old workout' }]), 1); // names no longer in the plan are skipped
  assert.equal(nextPlan(plan, []), 0);
  assert.equal(nextPlan([], sorted), 0);
});

test("makeDraft, doneCount: today's workout from the plan, nothing ticked", () => {
  const d = makeDraft(plan[1], { exercises, index: indexSessions(sessions), today: '2026-12-12' });
  assert.equal(d.made, '2026-12-12');
  assert.equal(d.date, '2026-12-12');
  assert.equal(d.name, 'Lower 2');
  assert.deepEqual(
    d.items.map(i => [i.ex, i.sets.map(s => [s.w, s.r])]),
    [
      [
        'Curl',
        [
          [7, 8],
          [7, 8],
        ],
      ],
      ['Squat', [[40, 9]]],
    ],
  );
  assert.equal(doneCount(d), 0);
  d.items[0].sets[1].done = true;
  d.items[1].sets[0].done = true;
  assert.equal(doneCount(d), 2);
});

test('isStaleDraft: only an untouched workout from an earlier day is replaced', () => {
  const d = {
    made: '2026-12-20',
    date: '2026-12-20',
    name: 'Lower 1',
    items: [{ ex: 'Squat', min: 6, max: 10, note: '', sets: [{ w: 40, r: 8, done: false }] }],
  };
  assert.equal(isStaleDraft(d, '2026-12-22'), true);
  assert.equal(isStaleDraft(d, '2026-12-20'), false); // made today
  assert.equal(isStaleDraft({ ...d, editId: 's1' }, '2026-12-22'), false); // editing a past session
  assert.equal(isStaleDraft({ ...d, dateSet: true }, '2026-12-22'), false); // dated by hand
  const ticked = structuredClone(d);
  ticked.items[0].sets[0].done = true;
  assert.equal(isStaleDraft(ticked, '2026-12-22'), false); // sets ticked
});

/* ---------- warm-up ---------- */
const WARMUPS = [
  ['dumbbells: 50% and 70%, to the nearest step', KG, 30, [[15, 10], [20, 4]]],
  ['a barbell counts the bar: 80 kg in all is 40 and 56', BARBELL, 30, [[10, 10], [17.5, 4]]],
  ['a light barbell warms up with the empty bar', BARBELL, 5, [[0, 10], [0, 4]].slice(0, 1)],
  ['a stack, in whole plates', PLATES, 9, [[5, 10], [6, 4]]],
  ['nothing lighter to warm up with', KG, 2.5, null],
  ['the empty bar itself', BARBELL, 0, null],
  ['no weight picked yet', KG, null, null],
  ['bodyweight', BW, 10, null],
  ['a hold', TIME, 0, null],
]; // prettier-ignore
for (const [name, info, w, want] of WARMUPS) test(`warmup: ${name}`, () => assert.deepEqual(warmup(info, w, 20), want));
