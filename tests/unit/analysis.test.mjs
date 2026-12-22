import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexSessions, lastDate, weekCounts, hardSets, trend, stalled, bodyStats, insights } from '../../src/core/analysis.js';
import { fresh } from '../../src/core/defaults.js';
import { addDays } from '../../src/core/dates.js';

const S = (id, date, entries, name = 'Upper body 1') => ({ id, date, name, entries });
const E = (ex, ...sets) => ({ ex, sets });

test('indexSessions: sorted sessions, each exercise\'s history and the training days', () => {
  const ss = [
    S('b', '2026-12-08', [E('Squat', [40, 8]), E('Curl')]),
    S('a', '2026-12-01', [E('Squat', [37.5, 8])]),
    S('c', '2026-12-08', [E('Curl', [6, 10])]),
  ];
  ss[1].entries[0].est = true;
  const ix = indexSessions(ss);
  assert.deepEqual(ix.sorted.map(s => s.id), ['a', 'b', 'c']);           // same day keeps its order
  assert.deepEqual(ix.dates, ['2026-12-01', '2026-12-08']);
  assert.deepEqual(ix.byEx.Squat, [{ date: '2026-12-01', sets: [[37.5, 8]], est: true }, { date: '2026-12-08', sets: [[40, 8]], est: undefined }]);
  assert.deepEqual(ix.byEx.Curl, [{ date: '2026-12-08', sets: [[6, 10]], est: undefined }]);     // the entry with no sets is left out
  assert.equal(lastDate(ix), '2026-12-08');
  assert.equal(lastDate(indexSessions([])), null);
});

test('weekCounts: training days per Monday-to-Sunday week, this week last', () => {
  const dates = ['2026-12-01', '2026-12-03', '2026-12-07', '2026-12-13', '2026-12-14', '2026-12-22'];
  assert.deepEqual(weekCounts(dates, '2026-12-23', 4), [
    { start: '2026-11-30', n: 2 },
    { start: '2026-12-07', n: 2 },       // Monday and Sunday
    { start: '2026-12-14', n: 1 },
    { start: '2026-12-21', n: 1 },
  ]);
  assert.deepEqual(weekCounts([], '2026-12-23', 1), [{ start: '2026-12-21', n: 0 }]);
});

test('hardSets: sets within 10% of the day\'s top weight, per muscle, dates inclusive', () => {
  const exercises = { Bench: { muscle: 'Chest', type: 'barbell' }, Dip: { muscle: 'Triceps', type: 'bw' } };
  const ss = [
    S('a', '2026-12-01', [E('Bench', [40, 5], [36, 8], [35.5, 8], [20, 10])]),   // 40, 36 count (36 = 90%); 35.5 and 20 don't
    S('b', '2026-12-07', [E('Dip', [0, 10], [0, 8]), E('Fly', [10, 12])]),       // no load: every set counts; unknown exercise: Other
    S('c', '2026-12-08', [E('Bench', [40, 5])]),
    S('d', '2026-12-05', [E('Bench')]),
  ];
  assert.deepEqual(hardSets(ss, exercises, '2026-12-01', '2026-12-07'), { Chest: 2, Triceps: 2, Other: 1 });
  assert.deepEqual(hardSets(ss, exercises, '2026-12-02', '2026-12-08'), { Triceps: 2, Other: 1, Chest: 1 });
  assert.deepEqual(hardSets(ss, exercises, '2027-01-01', '2027-01-31'), {});
});

test('trend: % change against the last point at least 6 weeks earlier and within 150 days', () => {
  const p = (date, v) => ({ date, v });
  assert.equal(trend([]), null);
  assert.equal(trend([p('2026-12-01', 100)]), null);
  assert.equal(trend([p('2026-11-01', 100), p('2026-12-01', 110)]), null);                       // only 30 days apart
  assert.ok(Math.abs(trend([p('2026-09-01', 100), p('2026-11-01', 105), p('2026-12-01', 110)]) - 10) < 1e-9);   // 1 Nov is too recent
  assert.ok(Math.abs(trend([p('2026-10-20', 100), p('2026-12-01', 90)]) + 10) < 1e-9);         // exactly 42 days
  assert.equal(trend([p('2026-06-01', 100), p('2026-12-01', 120)]), null);                       // more than 150 days
});

test('stalled: no gain over 0.5% across the last 4 sessions, within 75 days', () => {
  const pts = (...vs) => vs.map((v, i) => ({ date: addDays('2026-10-01', i * 7), v }));
  assert.equal(stalled(pts(100, 101, 102)), false);                 // fewer than 4
  assert.equal(stalled(pts(100, 99, 101, 100.4)), true);
  assert.equal(stalled(pts(100, 99, 101, 100.6)), false);
  assert.equal(stalled(pts(120, 100, 99, 101, 100)), true);          // only the last 4 count
  const spread = [{ date: '2026-08-01', v: 100 }, { date: '2026-09-01', v: 100 }, { date: '2026-10-01', v: 100 }, { date: '2026-10-16', v: 100 }];
  assert.equal(stalled(spread), false);                              // 76 days
});

test('bodyStats: latest values, change against 3+ weeks earlier, protein days this week', () => {
  const body = [
    { date: '2026-12-21', weight: 80, waist: null, protein: true },
    { date: '2026-11-20', weight: 82, waist: 86, protein: false },
    { date: '2026-12-01', weight: 81.5, waist: 85, protein: true },
    { date: '2026-12-16', weight: null, waist: 84.5, protein: true },
    { date: '2026-12-15', weight: null, waist: null, protein: true },     // 7 days before the 22nd: not this week
  ];
  const b = bodyStats(body, '2026-12-22');
  assert.equal(b.weight, 80);
  assert.equal(b.waist, 84.5);
  assert.equal(b.dW, -2);                // against 20 Nov: 1 Dec is only 20 days before the 21st
  assert.equal(b.dWaist, -1.5);          // 84.5 on the 16th against 86 on 20 Nov (26 days)
  assert.equal(b.protein, 2);
  assert.equal(b.last, '2026-12-21');
  assert.deepEqual(b.weights.map(x => x.weight), [82, 81.5, 80]);
  const none = bodyStats([], '2026-12-22');
  assert.deepEqual([none.weight, none.waist, none.dW, none.dWaist, none.protein, none.last], [null, null, null, null, 0, null]);
});

/* ---------- insights ---------- */
const TODAY = '2026-12-23';           // a Wednesday
/** A state with sessions on the given days ago, each doing `entries`, and body entries every few days with protein ticked. */
function state({ days = [], entries = () => [], body = true, protein = true } = {}) {
  const st = fresh();
  st.sessions = days.map((d, i) => S('s' + i, addDays(TODAY, -d), entries(i, d)));
  if (body) st.body = [0, 1, 2, 3, 4, 5, 6].map(d => ({ date: addDays(TODAY, -d), weight: 80, waist: 85, protein }));
  return st;
}
const full = () => [E('Barbell bench press', [30, 8], [30, 8], [30, 8]), E('Seated machine row', [8, 10], [8, 10], [8, 10]),
  E('Seated DB press', [20, 8], [20, 8], [20, 8]), E('Back squat', [40, 8], [40, 8], [40, 8]), E('Deadlift', [60, 5], [60, 5], [60, 5])];
const fourAWeek = Array.from({ length: 16 }, (_, i) => 1 + Math.floor(i / 4) * 7 + (i % 4));     // 4 days a week for 4 weeks, last one yesterday
const titles = st => insights(st, indexSessions(st.sessions), TODAY).map(x => x.t);

test('insights: with no sessions, bring in history', () => {
  assert.deepEqual(titles(state()), ['Bring in your history']);
});

test('insights: on track when attendance, volume, progress and body logging are fine', () => {
  const st = state({ days: fourAWeek, entries: (i) => full().map(e => ({ ...e, sets: e.sets.map(([w, r]) => [w + 2.5 * (16 - i), r]) })) });
  assert.deepEqual(insights(st, indexSessions(st.sessions), TODAY), [{ t: 'On track', d: 'Keep adding reps, then weight.' }]);
});

test('insights: a long gap comes first, with different advice after two weeks', () => {
  const week = state({ days: fourAWeek.map(d => d + 6), entries: full });
  assert.equal(titles(week)[0], '7 days since your last session');
  assert.match(insights(week, indexSessions(week.sessions), TODAY)[0].d, /^Go today\. Missing one more week/);
  const long = state({ days: [20], entries: full });
  assert.equal(titles(long)[0], '20 days since your last session');
  assert.match(insights(long, indexSessions(long.sessions), TODAY)[0].d, /about 90%/);
});

test('insights: low attendance over the last 4 full weeks', () => {
  const st = state({ days: [1, 9, 16, 23], entries: full });          // yesterday is this week, so 3 in the 4 weeks before
  assert.ok(titles(st).includes('0.8 sessions a week over the last 4 full weeks'));
});

test('insights: low volume lists the three lowest of chest, back, shoulders, quads, hamstrings & glutes', () => {
  const st = state({ days: fourAWeek, entries: () => [E('Barbell bench press', [30, 8], [30, 8], [30, 8])] });
  const low = titles(st).find(t => t.startsWith('Low volume'));
  assert.equal(low, 'Low volume: back 0, shoulders 0, quads 0 hard sets a week');
});

test('insights: a stalled key lift, the first one only', () => {
  const st = state({ days: fourAWeek, entries: full });          // the same weights every time
  assert.ok(titles(st).includes('No progress on barbell bench press in 4 sessions'));
  assert.ok(!titles(st).includes('No progress on back squat in 4 sessions'));
});

test('insights: body logging and protein', () => {
  const growing = (i) => full().map(e => ({ ...e, sets: e.sets.map(([w, r]) => [w + 2.5 * (16 - i), r]) }));
  assert.ok(titles(state({ days: fourAWeek, entries: growing, body: false })).includes('Log weight and waist this week'));
  assert.ok(titles(state({ days: fourAWeek, entries: growing, protein: false })).includes('Protein target hit 0 of the last 7 days'));
});

test('insights: at most three', () => {
  const st = state({ days: [8, 30, 40], entries: () => [E('Barbell bench press', [30, 8])], body: false });
  assert.equal(titles(st).length, 3);
});
