import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  indexSessions,
  easierDone,
  steadyWeeks,
  lastDate,
  weekCounts,
  hardSets,
  plannedSets,
  attendance,
  volume,
  trend,
  stalled,
  bodyStats,
  insights,
} from '../../src/core/analysis.js';
import { fresh } from '../../src/core/defaults.js';
import { addDays } from '../../src/core/dates.js';
import { MUSCLES } from '../../src/core/data.js';

const S = (id, date, entries, name = 'Upper body 1') => ({ id, date, name, entries });
const E = (ex, ...sets) => ({ ex, sets });

test("indexSessions: sorted sessions, each exercise's history and the training days", () => {
  const ss = [
    S('b', '2026-12-08', [E('Squat', [40, 8]), E('Curl')]),
    S('a', '2026-12-01', [E('Squat', [37.5, 8])]),
    S('c', '2026-12-08', [E('Curl', [6, 10])]),
  ];
  ss[1].entries[0].est = true;
  const ix = indexSessions(ss);
  assert.deepEqual(
    ix.sorted.map(s => s.id),
    ['a', 'b', 'c'],
  ); // same day keeps its order
  assert.deepEqual(ix.dates, ['2026-12-01', '2026-12-08']);
  assert.deepEqual(ix.byEx.Squat, [
    { date: '2026-12-01', sets: [[37.5, 8]], est: true },
    { date: '2026-12-08', sets: [[40, 8]], est: undefined },
  ]);
  assert.deepEqual(ix.byEx.Curl, [{ date: '2026-12-08', sets: [[6, 10]], est: undefined }]); // the entry with no sets is left out
  assert.equal(lastDate(ix), '2026-12-08');
  assert.equal(lastDate(indexSessions([])), null);
});

test('indexSessions: an easier session is a training day but not part of any exercise history', () => {
  const ix = indexSessions([
    S('a', '2026-12-01', [E('Squat', [40, 8])]),
    { ...S('b', '2026-12-08', [E('Squat', [40, 5])]), easy: true },
  ]);
  assert.deepEqual(
    ix.byEx.Squat.map(h => h.date),
    ['2026-12-01'],
  );
  assert.deepEqual([ix.dates.length, ix.sorted.length], [2, 2]);
});

test('weekCounts: training days per Monday-to-Sunday week, this week last', () => {
  const dates = ['2026-12-01', '2026-12-03', '2026-12-07', '2026-12-13', '2026-12-14', '2026-12-22'];
  assert.deepEqual(weekCounts(dates, '2026-12-23', 4), [
    { start: '2026-11-30', n: 2 },
    { start: '2026-12-07', n: 2 }, // Monday and Sunday
    { start: '2026-12-14', n: 1 },
    { start: '2026-12-21', n: 1 },
  ]);
  assert.deepEqual(weekCounts([], '2026-12-23', 1), [{ start: '2026-12-21', n: 0 }]);
});

test("hardSets: sets within 10% of the day's top weight, per muscle, dates inclusive", () => {
  const exercises = { Bench: { muscle: 'Chest', type: 'barbell' }, Dip: { muscle: 'Triceps', type: 'bw' } };
  const ss = [
    S('a', '2026-12-01', [E('Bench', [40, 5], [36, 8], [35.5, 8], [20, 10])]), // 40, 36 count (36 = 90%); 35.5 and 20 don't
    S('b', '2026-12-07', [E('Dip', [0, 10], [0, 8]), E('Fly', [10, 12])]), // no load: every set counts; unknown exercise: Other
    S('c', '2026-12-08', [E('Bench', [40, 5])]),
    S('d', '2026-12-05', [E('Bench')]),
  ];
  assert.deepEqual(hardSets(ss, exercises, '2026-12-01', '2026-12-07'), { Chest: 2, Triceps: 2, Other: 1 });
  assert.deepEqual(hardSets(ss, exercises, '2026-12-02', '2026-12-08'), { Triceps: 2, Other: 1, Chest: 1 });
  assert.deepEqual(hardSets(ss, exercises, '2027-01-01', '2027-01-31'), {});
});

test('hardSets: helper muscles get half a set', () => {
  const exercises = {
    Bench: { muscle: 'Chest', type: 'barbell', also: ['Triceps', 'Shoulders'] },
    Pushdown: { muscle: 'Triceps', type: 'plates' },
  };
  const ss = [S('a', '2026-12-01', [E('Bench', [40, 5], [40, 5], [40, 4], [20, 10]), E('Pushdown', [5, 12])])];
  assert.deepEqual(hardSets(ss, exercises, '2026-12-01', '2026-12-01'), { Chest: 3, Triceps: 2.5, Shoulders: 1.5 });
});

/* ---------- planned volume ---------- */
test('plannedSets: sets across the rotation × sessions a week ÷ workouts, direct and with half credit', () => {
  const { plan, exercises } = fresh();
  // Problem 8: the default plan never reached the "10 or more" the app asked for.
  assert.deepEqual(plannedSets(plan, exercises, 4), {
    Chest: { direct: 9, total: 9 },
    Triceps: { direct: 3, total: 9 }, // half of 9 chest and 3 shoulder-press sets
    Back: { direct: 9, total: 10.5 },
    Biceps: { direct: 3, total: 7.5 },
    Shoulders: { direct: 8, total: 8 },
    Abs: { direct: 6, total: 6 },
    Quads: { direct: 11, total: 11 },
    'Hamstrings & glutes': { direct: 8, total: 12 },
    Calves: { direct: 6, total: 6 },
  });
  const three = plannedSets(plan, exercises, 3);
  assert.deepEqual(
    [three.Chest, three.Quads],
    [
      { direct: 6.75, total: 6.75 },
      { direct: 8.25, total: 8.25 },
    ],
  );
  assert.deepEqual(plannedSets([], exercises, 4), {});
  assert.deepEqual(plannedSets([{ name: 'A', items: [] }], exercises, 4), {});
});

test('attendance: training days a week over the last 4 full weeks', () => {
  // Wednesday 23 Dec: the 4 full weeks are 23 Nov to 20 Dec
  const dates = ['2026-11-22', '2026-11-23', '2026-12-05', '2026-12-20', '2026-12-21'];
  assert.deepEqual(attendance(dates, '2026-12-23'), {
    days: 3,
    perWeek: 0.75,
    from: '2026-11-23',
    to: '2026-12-20',
    covered: true,
  });
  assert.equal(attendance([], '2026-12-23').perWeek, 0);
  // Only a log that goes back to the first Monday has a fair average.
  for (const [first, covered] of [
    ['2026-11-23', true],
    ['2026-11-24', false],
  ])
    assert.equal(attendance([first, '2026-12-05'], '2026-12-23').covered, covered, first);
  assert.equal(attendance([], '2026-12-23').covered, false);
});

test('volume: per muscle, the last 7 days, the average over the last 4 full weeks and the plan', () => {
  const st = fresh();
  st.plan = [{ name: 'A', items: [{ ex: 'Barbell bench press', sets: 3, min: 6, max: 10 }] }];
  st.settings.target = 3;
  const bench = E('Barbell bench press', [30, 8], [30, 8]);
  st.sessions = [
    S('old', '2026-11-22', [bench]), // before the 4 full weeks
    S('a', '2026-11-23', [bench]),
    S('b', '2026-12-20', [bench, E('Leg curl', [6, 10])]), // in the 4 weeks and in the last 7 days
    S('c', '2026-12-22', [bench]), // this week
  ];
  assert.deepEqual(volume(st, '2026-12-23'), [
    { muscle: 'Chest', week: 4, avg: 1, planned: 9 },
    { muscle: 'Hamstrings & glutes', week: 1, avg: 0.25, planned: 0 },
    { muscle: 'Triceps', week: 2, avg: 0.5, planned: 4.5 },
  ]);
  const order = volume(fresh(), '2026-12-23').map(r => r.muscle);
  assert.deepEqual(
    order,
    MUSCLES.filter(m => m !== 'Other'),
  );
});

test('trend: % change against the last point at least 6 weeks earlier and within 150 days', () => {
  const p = (date, v) => ({ date, v });
  assert.equal(trend([]), null);
  assert.equal(trend([p('2026-12-01', 100)]), null);
  assert.equal(trend([p('2026-11-01', 100), p('2026-12-01', 110)]), null); // only 30 days apart
  assert.ok(Math.abs(trend([p('2026-09-01', 100), p('2026-11-01', 105), p('2026-12-01', 110)]) - 10) < 1e-9); // 1 Nov is too recent
  assert.ok(Math.abs(trend([p('2026-10-20', 100), p('2026-12-01', 90)]) + 10) < 1e-9); // exactly 42 days
  assert.equal(trend([p('2026-06-01', 100), p('2026-12-01', 120)]), null); // more than 150 days
});

test('stalled: no gain over 0.5% across the last 4 sessions, within 75 days', () => {
  const pts = (...vs) => vs.map((v, i) => ({ date: addDays('2026-10-01', i * 7), v }));
  assert.equal(stalled(pts(100, 101, 102)), false); // fewer than 4
  assert.equal(stalled(pts(100, 99, 101, 100.4)), true);
  assert.equal(stalled(pts(100, 99, 101, 100.6)), false);
  assert.equal(stalled(pts(120, 100, 99, 101, 100)), true); // only the last 4 count
  const spread = [
    { date: '2026-08-01', v: 100 },
    { date: '2026-09-01', v: 100 },
    { date: '2026-10-01', v: 100 },
    { date: '2026-10-16', v: 100 },
  ];
  assert.equal(stalled(spread), false); // 76 days
});

test('bodyStats: latest values, change against 3+ weeks earlier, protein days this week', () => {
  const body = [
    { date: '2026-12-21', weight: 80, waist: null, protein: true },
    { date: '2026-11-20', weight: 82, waist: 86, protein: false },
    { date: '2026-12-01', weight: 81.5, waist: 85, protein: true },
    { date: '2026-12-16', weight: null, waist: 84.5, protein: true },
    { date: '2026-12-15', weight: null, waist: null, protein: true }, // 7 days before the 22nd: not this week
  ];
  const b = bodyStats(body, '2026-12-22');
  assert.equal(b.weight, 80);
  assert.equal(b.waist, 84.5);
  assert.equal(b.dW, -2); // against 20 Nov: 1 Dec is only 20 days before the 21st
  assert.equal(b.dWaist, -1.5); // 84.5 on the 16th against 86 on 20 Nov (26 days)
  assert.equal(b.protein, 2);
  assert.equal(b.last, '2026-12-21');
  assert.deepEqual(
    b.weights.map(x => x.weight),
    [82, 81.5, 80],
  );
  const none = bodyStats([], '2026-12-22');
  assert.deepEqual(
    [none.weight, none.waist, none.dW, none.dWaist, none.protein, none.last],
    [null, null, null, null, 0, null],
  );
});

/* ---------- insights ---------- */
const TODAY = '2026-12-21'; // a Monday; the last 4 full weeks are 23 Nov to 20 Dec
const day = (week, i) => addDays('2026-11-23', week * 7 + i);
/** Sessions from the default plan, in rotation: `counts[w]` in full week w, every other day up to Sunday, on a log that goes back further. `sets(item, n)` gives an exercise's sets in session n. */
function log(counts, sets = grow, st = fresh()) {
  st.sessions.push(S('before', '2026-11-22', [], 'Before'));
  let n = 0;
  counts.forEach((c, w) => {
    for (let i = 0; i < c; i++, n++) {
      const p = st.plan[n % st.plan.length];
      st.sessions.push(
        S(
          's' + n,
          day(w, 6 - 2 * (c - 1 - i)),
          p.items.map(it => ({ ex: it.ex, sets: sets(it, n) })),
          p.name,
        ),
      );
    }
  });
  st.body = [0, 1, 2, 3, 4, 5, 6].map(d => ({ date: addDays(TODAY, -d), weight: 80, waist: 85, protein: true }));
  return st;
}
/** Every planned set, a little better each time. */
const grow = (it, n) => Array.from({ length: it.sets }, () => [20 + 2.5 * n, it.min + Math.floor(n / 4)]);
/** Every planned set, never better. */
const flat = it => Array.from({ length: it.sets }, () => [20, it.min]);
const advice = (st, today = TODAY) => insights(st, indexSessions(st.sessions), today);
const titles = (st, today) => advice(st, today).map(x => x.t);

test('insights: nothing logged yet', () => {
  const [x, ...rest] = advice(fresh());
  assert.equal(x.t, 'No workouts logged yet');
  assert.equal(x.action, 'workout');
  assert.deepEqual(rest, []);
});

test('insights: every item has a title, one sentence saying what to do, and how it was worked out', () => {
  const states = [
    fresh(),
    log([4, 4, 4, 4]),
    log([4, 4, 4, 4], flat),
    log([3, 3, 3, 3]),
    log([1, 1, 1, 1]),
    log([4, 4, 4, 0]),
    { ...log([4, 4, 4, 4]), body: [] },
    log([4, 4, 4, 4], (it, n) => grow(it, n).slice(0, 1)),
  ];
  for (const st of states)
    for (const x of advice(st)) {
      assert.ok(x.t && !x.t.endsWith('.'), x.t);
      assert.match(x.d, /^[^.]+(\.\d[^.]*)*\.$/, x.d); // one sentence
      assert.ok(x.why.length > 30, x.t);
      assert.ok([null, 'workout', 'weight', 'protein'].includes(x.action), x.t);
    }
});

test('insights: on track when attendance, volume, progress and body logging are fine', () => {
  assert.deepEqual(titles(log([4, 4, 4, 4])), ['On track: 4.0 sessions a week']);
});

/* Attendance is one cause: it takes one line, and low volume, its symptom, isn't listed with it. */
for (const [name, counts, first] of [
  ['a week without training', [4, 4, 4, 0], '8 days since your last session'],
  ['under 3 a week', [3, 3, 3, 2], '2.8 sessions a week over the last 4 full weeks'],
  ['one a week', [1, 1, 1, 1], '1.0 sessions a week over the last 4 full weeks'],
  ['3 a week on a plan of 4', [3, 3, 3, 3], '3.0 of 4 planned sessions a week'],
])
  test(`insights: low attendance (${name}) is one item, without low volume`, () => {
    const all = titles(log(counts));
    assert.equal(all[0], first);
    assert.equal(all.filter(t => /session.* a week|since your last/.test(t)).length, 1);
    assert.ok(!all.some(t => t.includes('planned sets')), all.join(' | '));
  });

test('insights: low attendance hides low volume even when sets were skipped as well', () => {
  const skip = (it, n) => grow(it, n).slice(0, 1); // one set of each exercise
  for (const counts of [
    [4, 4, 4, 0],
    [2, 2, 2, 2],
    [3, 3, 3, 3],
  ]) {
    const all = titles(log(counts, skip));
    assert.equal(all.length, 1, all.join(' | '));
    assert.doesNotMatch(all[0], /planned sets/);
  }
  assert.match(titles(log([4, 4, 4, 4], skip))[0], /planned sets/); // the same sets with good attendance
});

/** Drops everything before `from`, as if the log began then. */
const since = (st, from) => ({ ...st, sessions: st.sessions.filter(s => s.date >= from) });
test('insights: a log that is not four full weeks old gets no advice based on the four-week average', () => {
  // The day after a first workout, the average would be 0.3 a week and most muscles at 0 sets.
  const first = since(log([0, 0, 0, 1]), '2026-12-20');
  assert.equal(first.sessions.length, 1);
  assert.deepEqual(titles(first), ['On track: 1 session logged so far']);
  assert.match(advice(first)[0].why, /starts once your log covers 4 full weeks/);
  assert.deepEqual(titles({ ...first, body: [] }), ['Weight and waist: not logged yet']);
  assert.deepEqual(titles(since(log([1, 1, 1, 1]), '2026-11-24')), ['On track: 4 sessions logged so far']);
  // Skipped sets wait as well: they are the same average.
  const skipped = log([4, 4, 4, 4], (it, n) => grow(it, n).slice(0, 1));
  assert.deepEqual(titles(since(skipped, '2026-11-24')), ['On track: 15 sessions logged so far']);
  assert.match(titles(since(skipped, '2026-11-23'))[0], /planned sets/); // from the first Monday on
});

test('insights: a new log still hears about a week off', () => {
  const first = since(log([0, 0, 0, 1]), '2026-12-20');
  first.body.push({ date: '2026-12-26', weight: 80, waist: 85, protein: true });
  assert.equal(titles(first, '2026-12-26')[0], '6 days since your last session');
});

test('insights: 6 days off is flagged, 5 is not', () => {
  const st = log([4, 4, 4, 4]); // the last session is on Sunday 20 Dec
  st.body.push({ date: '2026-12-25', weight: 80, waist: 85, protein: true });
  assert.ok(!titles(st, '2026-12-25').some(t => t.includes('since your last session')));
  assert.equal(titles(st, '2026-12-26')[0], '6 days since your last session');
});

test('insights: after more than two weeks off, the advice is the lighter restart', () => {
  const st = log([4, 4, 4, 4]);
  assert.doesNotMatch(advice(st, '2027-01-03')[0].d, /90%/); // 14 days
  assert.match(advice(st, '2027-01-04')[0].d, /90%/); // 15 days, when targetFor lowers the weights
  assert.match(advice(st, '2027-01-04')[0].why, /20 Dec 2026/);
});

test('insights: 3 a week is enough when the plan is 3', () => {
  const st = log([3, 3, 3, 3]);
  st.settings.target = 3;
  assert.deepEqual(titles(st), ['On track: 3.0 sessions a week']);
});

test('insights: no "start" button when today is already logged', () => {
  const st = log([1, 1, 1, 1]);
  assert.equal(advice(st)[0].action, 'workout');
  st.sessions.push(S('now', TODAY, []));
  assert.equal(advice(st)[0].action, null);
});

test('insights: low volume compares with the plan, furthest behind first', () => {
  // Good attendance, but only 2 of 3 chest sets each time and no calf raises.
  const st = log([4, 4, 4, 4], (it, n) => {
    if (it.ex.includes('calf')) return [];
    return grow(it, n).slice(
      0,
      it.ex.includes('press') && it.ex !== 'Seated DB press' && it.ex !== 'Leg press' ? 2 : 9,
    );
  });
  const x = advice(st)[0];
  assert.equal(x.t, 'Calves: 0 of 6 planned sets a week');
  assert.equal(x.d, 'Do every planned set for calves and chest this week.');
  assert.match(x.why, /within 10% of your heaviest weight that day/);
  assert.equal(titles(st).length, 1);
});

test('insights: example from the roadmap', () => {
  const st = log([4, 4, 4, 4], (it, n) => grow(it, n).slice(0, /bench|Incline/.test(it.ex) ? 2 : 9));
  assert.equal(titles(st)[0], 'Chest: 6 of 9 planned sets a week');
});

test('insights: sets lost to a missed session are not called skipped sets', () => {
  // 13 sessions of 16 with every set done: quads get 33 of 44 sets (75%) only because of which workouts fell out.
  assert.deepEqual(titles(log([4, 3, 3, 3])), ['On track: 3.3 sessions a week']);
});

test('insights: a muscle at 80% of the plan is fine, just under is not', () => {
  const st = fresh();
  st.settings.target = 4;
  st.plan = [{ name: 'A', items: [{ ex: 'Leg extension', sets: 5, min: 10, max: 15 }] }];
  const sets = k => (it, n) => Array.from({ length: k(n) }, () => [5 + n, 10]);
  assert.deepEqual(
    titles(
      log(
        [4, 4, 4, 4],
        sets(() => 4),
        structuredClone(st),
      ),
    ),
    ['On track: 4.0 sessions a week'],
  );
  assert.equal(
    titles(
      log(
        [4, 4, 4, 4],
        sets(n => (n ? 4 : 3)),
        structuredClone(st),
      ),
    )[0],
    'Quads: 16 of 20 planned sets a week',
  );
});

test('insights: a stalled key lift, the first one only', () => {
  const st = log([4, 4, 4, 4], flat);
  st.settings.key = ['Back squat', 'Barbell bench press'];
  const x = advice(st);
  assert.deepEqual(
    x.map(i => i.t),
    ['Back squat: no gain in 4 sessions'],
  );
  assert.equal(x[0].d, 'Next time, keep the weight and get one more rep on one set.');
  assert.match(x[0].why, /est\. 1-rep max.* went from 72 kg on 25 Nov to 72 kg on 16 Dec/);
});

test('insights: a stalled bodyweight exercise or hold talks about reps or seconds', () => {
  const st = log([4, 4, 4, 4], flat);
  st.settings.key = ['Pull-ups'];
  assert.equal(advice(st)[0].d, 'Next time, get one more rep on one set.');
  assert.match(advice(st)[0].why, /^Your best set went from 5 reps on/);
  st.settings.key = ['Plank'];
  assert.equal(advice(st)[0].d, 'Next time, hold one set 5 seconds longer.');
  assert.match(advice(st)[0].why, /^Your best hold went from 45 s on/);
});

test('insights: weight, waist and protein', () => {
  const st = log([4, 4, 4, 4]);
  assert.deepEqual(
    advice({ ...st, body: [] }).map(x => [x.t, x.action]),
    [['Weight and waist: not logged yet', 'weight']],
  );
  const at = d => ({ ...st, body: [{ date: addDays(TODAY, -d), weight: 80, waist: null, protein: true }] });
  assert.equal(titles(at(9))[0], 'Weight and waist: not logged for 9 days');
  assert.equal(titles(at(8))[0], 'Protein: target hit on 0 of the last 7 days');
  const some = { ...st, body: st.body.map((b, i) => ({ ...b, protein: i < 4 })) };
  assert.deepEqual(
    advice(some).map(x => [x.t, x.d, x.action]),
    [
      [
        'Protein: target hit on 4 of the last 7 days',
        'Eat 130 g of protein today, then tick it under Body.',
        'protein',
      ],
    ],
  );
});

test('insights: at most three, attendance first', () => {
  const st = log([2, 2, 2, 2], flat);
  st.body = [];
  st.settings.key = ['Barbell bench press', 'Back squat'];
  const all = titles(st);
  assert.equal(all[0], '2.0 sessions a week over the last 4 full weeks');
  assert.ok(all.length <= 3);
});

/* ---------- easier weeks ---------- */
/** `n` full weeks of 4 sessions up to Sunday 20 December, after one of a single session. */
function steady(n) {
  const st = log([]);
  st.sessions = [S('first', addDays('2026-12-14', -7 * n), [])];
  for (let w = 0; w < n; w++)
    for (const d of [0, 2, 4, 6]) st.sessions.push(S(`w${w}d${d}`, addDays('2026-12-14', d - 7 * w), []));
  return st;
}
const index = st => indexSessions(st.sessions);
test('steadyWeeks: full weeks in a row with 3 or more sessions, back from last week', () => {
  assert.equal(steadyWeeks(index(steady(8)), TODAY), 8);
  assert.equal(steadyWeeks(index(steady(8)), '2026-12-27'), 8); // this week isn't counted yet
  assert.equal(steadyWeeks(index(steady(8)), '2026-12-28'), 0); // and then it was missed
  assert.equal(steadyWeeks(index(log([4, 2, 3, 3])), TODAY), 2);
  assert.equal(steadyWeeks(indexSessions([]), TODAY), 0);
  const st = steady(8);
  st.sessions.find(s => s.id === 'w2d4').easy = true; // an easier session starts the count again
  assert.equal(steadyWeeks(index(st), TODAY), 2);
});
test('easierDone: easier sessions this week, Monday to Sunday', () => {
  const st = log([]);
  for (const date of ['2026-12-13', '2026-12-14', '2026-12-20']) st.sessions.push({ ...S(date, date, []), easy: true });
  st.sessions.push(S('n', '2026-12-16', []));
  assert.equal(easierDone(index(st), '2026-12-20'), 2);
  assert.equal(easierDone(index(st), '2026-12-21'), 0);
});

test('insights: 8 steady weeks bring up an easier week, and hold back what it contradicts', () => {
  // Nothing but empty sessions, so without the easier week every muscle would be flagged.
  assert.match(titles(steady(7))[0], /planned sets a week$/);
  const st = steady(8);
  assert.deepEqual(titles(st), ['8 weeks in a row with 3 or more sessions']);
  assert.equal(advice(st)[0].action, 'workout');
  assert.match(advice(st)[0].why, /last 8 full weeks/);
  assert.deepEqual(titles(steady(11)), ['11 weeks in a row with 3 or more sessions']); // until it is taken
  st.body = [];
  assert.deepEqual(titles(st), ['8 weeks in a row with 3 or more sessions', 'Weight and waist: not logged yet']);
});
test('insights: 3 sessions a week on a plan of 4 for 8 weeks suggests an easier week, not another session', () => {
  const three = n => {
    const st = steady(n);
    return { ...st, sessions: st.sessions.filter(s => !s.id.endsWith('d2')) };
  };
  assert.deepEqual(titles(three(7)), ['3.0 of 4 planned sessions a week']);
  assert.deepEqual(titles(three(8)), ['8 weeks in a row with 3 or more sessions']);
});
test('insights: during an easier week, and the Monday after', () => {
  const st = steady(8);
  st.sessions.push({ ...S('e', '2026-12-21', []), easy: true });
  assert.deepEqual(titles(st, '2026-12-21'), ['Easier week: 1 session done']);
  assert.equal(advice(st, '2026-12-21')[0].action, null); // today is logged
  assert.equal(advice(st, '2026-12-22')[0].action, 'workout');
  st.sessions.push({ ...S('e2', '2026-12-23', []), easy: true });
  assert.deepEqual(titles(st, '2026-12-24'), [
    'Easier week: 2 sessions done',
    'Protein: target hit on 4 of the last 7 days',
  ]);
  assert.match(titles(st, '2026-12-28')[0], /planned sets a week$/); // back to normal
});
test('insights: 6 days off comes before the easier week', () => {
  const st = steady(8);
  st.sessions = st.sessions.filter(s => s.date < '2026-12-17'); // Monday and Wednesday, plus Tuesday below
  st.sessions.push(S('x', '2026-12-15', []));
  assert.equal(steadyWeeks(index(st), '2026-12-22'), 8);
  assert.equal(titles(st, '2026-12-22')[0], '6 days since your last session');
});
test('insights and trends: an easier session never looks like a stall', () => {
  const st = log([4, 4, 4, 4]);
  const press = index(st).byEx['Barbell bench press'].length;
  st.sessions.push({ ...S('e', '2026-12-21', [E('Barbell bench press', [20, 3])]), easy: true });
  assert.equal(index(st).byEx['Barbell bench press'].length, press);
  assert.deepEqual(
    titles(st, '2026-12-28').filter(t => /no gain/.test(t)),
    [],
  );
});
test("insights: an easier week doesn't read as skipped sets afterwards", () => {
  // 3 normal weeks and an easier one: 2 sets of each exercise instead of 2 or 3.
  const st = log([4, 4, 4, 4], (it, n) => (n < 12 ? grow(it, n) : grow(it, n).slice(0, 2)));
  for (const s of st.sessions.slice(-4)) s.easy = true;
  assert.deepEqual(titles(st), ['On track: 4.0 sessions a week']);
});
