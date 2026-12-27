/* The calculator, against cases worked out by hand from the rules in Appendix A of docs/ROADMAP.md, and the pace advice. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../src/core/goals.js';
import { addDays } from '../../src/core/dates.js';

/** A man of 30, 180 cm and 80 kg (BMI 24.7), 4 sessions a week, mostly sitting. */
const man = { sex: 'male', age: 30, height: 180, weight: 80, sessions: 4, daily: 'sit', goal: 'maintain' };
/** A woman of 40, 165 cm and 65 kg, 3 sessions a week, on her feet. */
const woman = { sex: 'female', age: 40, height: 165, weight: 65, sessions: 3, daily: 'feet', goal: 'lose' };
const grams = p => {
  const r = G.yourNumbers(p);
  assert.equal(r.kind, 'ok');
  return [r.calories, r.protein, r.fat, r.carbs, r.floored];
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('a man, for each goal', () => {
  // At rest 800 + 1125 − 150 + 5 = 1780; × 1.55 = 2759 a day.
  const r = G.yourNumbers(man);
  near(r.rest, 1780);
  near(r.times, 1.55);
  near(r.burn, 2759);
  // 2759 → 2750. Protein 1.8 × 80 = 144 → 145. Fat 687.5 ÷ 9 = 76.4 → 75. Carbs (2750 − 580 − 675) ÷ 4 = 373.75 → 375.
  assert.deepEqual(grams(man), [2750, 145, 75, 375, false]);
  // 2759 × 0.8 = 2207 → 2200. Protein 2.2 × 80 = 176 → 175. Fat 550 ÷ 9 = 61.1 → 60. Carbs (2200 − 700 − 540) ÷ 4 = 240.
  assert.deepEqual(grams({ ...man, goal: 'lose' }), [2200, 175, 60, 240, false]);
  // 2759 × 1.1 = 3034.9 → 3050. Fat 762.5 ÷ 9 = 84.7 → 85. Carbs (3050 − 580 − 765) ÷ 4 = 426.25 → 425.
  assert.deepEqual(grams({ ...man, goal: 'gain' }), [3050, 145, 85, 425, false]);
});

test('a woman on her feet, losing fat', () => {
  // At rest 650 + 1031.25 − 200 − 161 = 1320.25; × (1.375 + 0.1) = 1947.37; × 0.8 = 1557.9 → 1550.
  const r = G.yourNumbers(woman);
  near(r.rest, 1320.25);
  near(r.times, 1.475);
  // Protein 143 → 145. Fat 387.5 ÷ 9 = 43.1 → 45. Carbs (1550 − 580 − 405) ÷ 4 = 141.25 → 140.
  assert.deepEqual(grams(woman), [1550, 145, 45, 140, false]);
});

test('the calorie floor: 1,200 for women and 1,500 for men, never less', () => {
  // At rest 500 + 968.75 − 300 − 161 = 1007.75; × 1.2 = 1209.3; × 0.8 = 967 → 1200.
  const small = { sex: 'female', age: 60, height: 155, weight: 50, sessions: 0, daily: 'sit', goal: 'lose' };
  // Protein 110. Fat 300 ÷ 9 = 33.3 → 35. Carbs (1200 − 440 − 315) ÷ 4 = 111.25 → 110.
  assert.deepEqual(grams(small), [1200, 110, 35, 110, true]);
  // At rest 580 + 1031.25 − 350 + 5 = 1266.25; × 1.2 × 0.8 = 1215.6 → 1500. Protein 127.6 → 130. Fat 41.7 → 40. Carbs (1500 − 520 − 360) ÷ 4 = 155.
  const older = { sex: 'male', age: 70, height: 165, weight: 58, sessions: 0, daily: 'sit', goal: 'lose' };
  assert.deepEqual(grams(older), [1500, 130, 40, 155, true]);
  // A target just under the floor is raised too, even when rounding would hide it: (600 + 1031.25 − 285 + 5) × 1.375 × 0.8 = 1486.4.
  const just = { ...older, weight: 60, sessions: 1, age: 57 };
  assert.deepEqual(grams(just).at(-1), true);
  for (let weight = 40; weight <= 150; weight += 5)
    for (const goal of ['lose', 'maintain', 'gain'])
      for (const [sex, floor] of [
        ['male', 1500],
        ['female', 1200],
      ]) {
        const r = G.yourNumbers({ sex, age: 80, height: 140, weight, sessions: 0, daily: 'sit', goal });
        assert.ok(r.calories >= floor && r.carbs >= 0, `${sex} ${weight} ${goal}`);
      }
});

test('when the floor takes away most of the cut, or all of it, that is said', () => {
  const loss = more => {
    const p = { sex: 'female', age: 60, height: 155, weight: 50, sessions: 0, daily: 'sit', goal: 'lose', ...more };
    return G.yourNumbers(p).loss;
  };
  assert.equal(loss({}), 'little'); // burns 1209, so 1200 is 1% less
  assert.equal(loss({ sex: 'male', age: 70, height: 165, weight: 58 }), 'little'); // burns 1519.5, so 1500 is 1% less
  assert.equal(loss({ weight: 60, age: 61 }), 'little'); // (600 + 968.75 − 305 − 161) × 1.2 = 1323.3; 1200 is 9.3% less
  assert.equal(loss({ weight: 60, age: 58 }), null); // (600 + 968.75 − 290 − 161) × 1.2 = 1341.3; 1200 is 10.5% less, over half the usual 20%
  assert.equal(loss({ age: 80, height: 145, weight: 45 }), 'none'); // (450 + 906.25 − 400 − 161) × 1.2 = 954.3, under the floor
  assert.equal(loss({ age: 80, height: 145, weight: 45, goal: 'maintain' }), null); // only about losing fat
  assert.equal(loss({ weight: 90 }), null); // no floor
  assert.equal(G.yourNumbers({ ...man, goal: 'lose' }).loss, null);
});

test('under 18: no numbers, whatever else is filled in', () => {
  assert.deepEqual(G.yourNumbers({ ...man, age: 17 }), { kind: 'young' });
  assert.deepEqual(G.yourNumbers({ ...man, age: 17, height: null, weight: null, goal: null }), { kind: 'young' });
  assert.deepEqual(G.yourNumbers({ ...man, age: 17, height: 1.8 }), { kind: 'young' });
  assert.equal(G.yourNumbers({ ...man, age: 18 }).kind, 'ok');
});

test('underweight: no numbers for losing fat, the usual ones for the other goals', () => {
  const thin = { ...man, weight: 59.9 }; // BMI 18.49; 18.5 is 59.94 kg at 180 cm
  assert.deepEqual(G.yourNumbers({ ...thin, goal: 'lose' }), { kind: 'underweight' });
  assert.equal(G.yourNumbers({ ...thin, goal: 'lose', weight: 60 }).kind, 'ok');
  for (const goal of ['maintain', 'gain']) assert.equal(G.yourNumbers({ ...thin, goal }).kind, 'ok');
  assert.equal(G.yourNumbers({ ...man, goal: 'lose', height: 200, weight: 74 }).kind, 'ok'); // exactly 18.5
});

test('over BMI 30, protein is counted on the weight that would give BMI 25', () => {
  // 110 kg at 175 cm is BMI 35.9; BMI 25 is 76.5625 kg. At rest 1100 + 1093.75 − 225 + 5 = 1973.75; × 1.575 × 0.8 = 2486.9 → 2500.
  const heavy = { sex: 'male', age: 45, height: 175, weight: 110, sessions: 2, daily: 'physical', goal: 'lose' };
  // Protein 2.2 × 76.5625 = 168.4 → 170. Fat 625 ÷ 9 = 69.4 → 70. Carbs (2500 − 680 − 630) ÷ 4 = 297.5 → 300.
  assert.deepEqual(grams(heavy), [2500, 170, 70, 300, false]);
  near(G.yourNumbers(heavy).proteinWeight, 76.5625);
  assert.equal(G.yourNumbers({ ...heavy, height: 200, weight: 120 }).proteinWeight, 120); // exactly BMI 30
});

test('activity by sessions a week and daily life, up to 1.9', () => {
  const at = daily => [0, 1, 3, 3.5, 4, 5, 6, 7, 10].map(n => +G.activity(n, daily).toFixed(3));
  assert.deepEqual(at('sit'), [1.2, 1.375, 1.375, 1.375, 1.55, 1.55, 1.725, 1.725, 1.725]);
  assert.deepEqual(at('feet'), [1.3, 1.475, 1.475, 1.475, 1.65, 1.65, 1.825, 1.825, 1.825]);
  assert.deepEqual(at('physical'), [1.4, 1.575, 1.575, 1.575, 1.75, 1.75, 1.9, 1.9, 1.9]);
});

test('missing answers are named, and slips like a height in metres are caught', () => {
  assert.deepEqual(G.yourNumbers({ ...man, sex: null, height: null, goal: null }), {
    kind: 'missing',
    fields: ['sex', 'height', 'goal'],
  });
  assert.deepEqual(G.yourNumbers({ ...man, height: 1.8 }), { kind: 'wrong', field: 'height' });
  assert.deepEqual(G.yourNumbers({ ...man, height: 1.8, goal: null }), { kind: 'wrong', field: 'height' });
  for (const [field, bad] of [
    ['age', [0, 121, NaN]],
    ['height', [99, 251, NaN]],
    ['weight', [29, 401, NaN]],
    ['sessions', [-1, 15, NaN]],
  ])
    for (const n of bad) assert.deepEqual(G.yourNumbers({ ...man, [field]: n }), { kind: 'wrong', field });
  for (const [field, ok] of [
    ['height', [100, 250]],
    ['weight', [30, 400]],
    ['sessions', [0, 14]],
    ['age', [18, 120]],
  ])
    for (const n of ok) assert.equal(G.yourNumbers({ ...man, [field]: n }).kind, 'ok');
  assert.equal(G.isSensible('height', null), false);
});

const TODAY = '2026-12-26';
/** Weigh-ins `ago` days before today, as [ago, kg]. */
const body = (...list) =>
  list.map(([ago, weight]) => ({ date: addDays(TODAY, -ago), weight, waist: null, protein: false }));
const week = (from, kg, n = 4) => Array.from({ length: n }, (_, i) => [from + i, kg]);

test('weekly weight: the last 7 days against the 7 before', () => {
  const w = G.weeklyWeight(
    body([0, 79], [1, 79.4], [2, 79.2], [6, 79.2], [7, 80], [9, 80.2], [10, 79.8], [12, 80], [13, 80]),
    TODAY,
  );
  near(w.kg, 79.2);
  near(w.change, -0.8);
  near(w.pct, -1);
  assert.deepEqual([w.n, w.nBefore, w.monthPct], [4, 5, null]);
});

test('weekly weight needs 4 weigh-ins in each of the two weeks', () => {
  assert.equal(G.weeklyWeight([], TODAY), null);
  assert.equal(G.weeklyWeight(body(...week(0, 80, 3), ...week(7, 80, 7)), TODAY), null);
  assert.equal(G.weeklyWeight(body(...week(0, 80, 7), ...week(7, 80, 3)), TODAY), null);
  assert.equal(G.weeklyWeight(body(...week(0, 80, 7), ...week(7, 80, 3), [14, 80]), TODAY), null); // 14 days ago is a third week
  assert.equal(G.weeklyWeight(body([-1, 80], ...week(0, 80, 3), ...week(7, 80)), TODAY), null); // a date in the future
  const noWeight = body(...week(0, 80), ...week(7, 80));
  noWeight[0].weight = null; // only the waist was measured
  assert.equal(G.weeklyWeight(noWeight, TODAY), null);
});

test('weekly weight against 4 weeks earlier', () => {
  const at = from => G.weeklyWeight(body(...week(0, 80.6), ...week(7, 80.4), ...week(from, 80)), TODAY).monthPct;
  near(at(28), 0.75);
  near(at(31), 0.75); // days 31–34 are still that week
  assert.equal(at(32), null); // one of the four is a day too early
  assert.equal(at(27), null); // one is a day too late
});

/** Sex and sessions not filled in. */
const someone = { sex: null, daily: 'sit', sessions: null };
/** Advice for a week that changed by `pct`, and 4 weeks that changed by `monthPct`. */
const advice = (goal, pct, { monthPct = null, kg = 80, age = 30, height = 180 } = {}) =>
  G.paceAdvice(goal, { kg, n: 5, nBefore: 5, change: 0, pct, monthPct }, { ...someone, age, height });

test('losing fat: 0.5–1% a week', () => {
  assert.match(advice('lose', -1.05), /^Faster than .* If next week is the same, eat 100–200 calories more a day\.$/);
  for (const pct of [-1.04, -1, -0.7, -0.5, -0.45])
    assert.equal(advice('lose', pct), 'On pace to lose fat: 0.5–1% a week.');
  assert.match(advice('lose', -0.44), /^Slower than .* eat 100–200 calories less a day or walk more\.$/);
  for (const pct of [-0.04, 0, 0.6])
    assert.match(advice('lose', pct), /^Not going down yet\. .* less a day or walk more\.$/);
});

test('maintaining: within 0.25% a week', () => {
  for (const pct of [-0.25, 0, 0.25, 0.25000000000000355])
    assert.equal(advice('maintain', pct), 'Holding steady: within 0.25% a week.');
  assert.match(advice('maintain', -0.26), /^Going down by more than 0\.25% .* more a day\.$/);
  assert.match(advice('maintain', 0.26), /^Going up by more than 0\.25% .* less a day or walk more\.$/);
});

test('gaining muscle is judged over 4 weeks: 0.5–1% a month', () => {
  assert.match(advice('gain', 0.9), /^Too early to judge\./);
  const month = monthPct => advice('gain', 0, { monthPct });
  assert.equal(
    month(1.1),
    'Up 1.1% in 4 weeks: faster than the 0.5–1% a month to aim for. Eat 100–200 calories less a day.',
  );
  for (const pct of [0.5, 0.7, 1])
    assert.equal(month(pct), `Up ${pct}% in 4 weeks: on pace to gain muscle, 0.5–1% a month.`);
  assert.equal(
    month(0.3),
    'Up 0.3% in 4 weeks: slower than the 0.5–1% a month to aim for. Eat 100–200 calories more a day.',
  );
  assert.match(month(0.04), /^No change in 4 weeks: slower .* more a day\.$/);
  assert.match(month(-0.04), /^No change in 4 weeks/);
  assert.match(month(-0.6), /^Down 0\.6% in 4 weeks: slower/);
});

test('one decimal, the same for what is shown and what is judged', () => {
  assert.deepEqual([0.75, (0.6 / 80) * 100, 0.74, -0.75, -0.04, 0].map(G.shown), [0.8, 0.8, 0.7, -0.8, -0, 0]);
  const edge = kg => {
    const w = G.weeklyWeight(body(...week(0, kg), ...week(7, 80)), TODAY);
    return [G.shown(w.pct), G.paceAdvice('lose', w, { ...someone, age: 30, height: 180 }).split(' ')[0]];
  };
  assert.deepEqual([79.2, 79.16, 79.1, 79.64, 79.7].map(edge), [
    [-1, 'On'], // 0.8 ÷ 80
    [-1.1, 'Faster'], // 1.05%
    [-1.1, 'Faster'],
    [-0.5, 'On'], // 0.45%
    [-0.4, 'Slower'],
  ]);
});

test('no goal yet: no advice about pace', () => assert.match(advice(null, -3), /^Choose a goal/));

test('under 18 or underweight, nobody is told to eat less', () => {
  for (const goal of ['lose', 'maintain', 'gain'])
    for (const pct of [-3, -0.7, -0.1, 0, 0.1, 3])
      for (const monthPct of [null, -2, 0, 0.7, 3]) {
        assert.equal(advice(goal, pct, { monthPct, age: 17 }), G.YOUNG);
        const low = advice(goal, pct, { monthPct, kg: 59 });
        assert.doesNotMatch(low, /less|walk|Slower than/, `${goal} ${pct} ${monthPct}: ${low}`);
        if (goal === 'lose') assert.equal(low, G.UNDERWEIGHT);
      }
  assert.match(advice('maintain', -1, { kg: 59 }), /more a day/);
  assert.match(advice('lose', -0.1, { age: null, height: null, kg: 59 }), /less a day/); // height not known: can't tell
});

test('nobody is told to eat less when that would go under the lowest target', () => {
  // Woman, 60, 155 cm, no training, sitting: burns (10 × kg + 968.75 − 300 − 161) × 1.2. The lowest target is 1200, so 200 less needs 1400.
  const who = { sex: 'female', age: 60, height: 155, daily: 'sit', sessions: 0 },
    say = (goal, kg, pct, monthPct = null, more = {}) =>
      G.paceAdvice(goal, { kg, n: 5, nBefore: 5, change: 0, pct, monthPct }, { ...who, ...more });
  const why = 'Eating less would take you under the lowest target Gymlog shows.';
  assert.equal(
    say('lose', 50, -0.1),
    `Slower than the 0.5–1% a week to aim for. If next week is the same, walk more. ${why}`,
  );
  assert.equal(
    say('maintain', 50, 0.6),
    `Going up by more than 0.25% a week. If next week is the same, walk more. ${why}`,
  );
  assert.equal(
    say('gain', 50, 0, 1.4),
    `Up 1.4% in 4 weeks: faster than the 0.5–1% a month to aim for. Walk more. ${why}`,
  );
  // The step is up to 200 calories, so a target of 1350 is too close and 1400 isn't.
  assert.match(say('maintain', 62, 0.6), /walk more\. Eating less/); // burns 1353 → 1350
  assert.match(say('maintain', 66, 0.6), /eat 100–200 calories less a day or walk more\.$/); // burns 1401 → 1400
  // Eating more is still fine there, and with an answer missing it can't tell.
  assert.match(say('lose', 50, -1.5), /eat 100–200 calories more a day\.$/);
  assert.match(say('lose', 50, -0.1, null, { sex: null }), /eat 100–200 calories less a day or walk more\.$/);
});

test('waist against height, cut to 2 decimals so that 0.50 always means half or more', () => {
  assert.equal(G.waistToHeight(94, 180), '0.52');
  assert.equal(G.waistToHeight(90, 180), '0.50');
  assert.equal(G.waistToHeight(89.9, 180), '0.49');
  assert.equal(G.waistToHeight(87, 150), '0.58'); // 87 ÷ 150 × 100 is 57.99… in binary
});
