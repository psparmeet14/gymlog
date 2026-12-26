import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../src/core/data.js';
import { fresh } from '../../src/core/defaults.js';

const sess = (id, date, entries = []) => ({ id, date, name: 'Upper body 1', entries });

test('VERSION and MUSCLES', () => {
  assert.equal(D.VERSION, 1);
  assert.ok(D.MUSCLES.includes('Hamstrings & glutes') && D.MUSCLES.at(-1) === 'Other');
});

test('isDate: real calendar days as YYYY-MM-DD only', () => {
  for (const s of ['2026-12-22', '2024-02-29']) assert.equal(D.isDate(s), true, s);
  for (const s of ['2026-02-29', '2026-13-01', '2026-1-5', '2026-12-22T10:00', '', null, 20261222])
    assert.equal(D.isDate(s), false, String(s));
});

test('versionOf: a whole number from 1 up, or null', () => {
  assert.equal(D.versionOf({ v: 1 }), 1);
  assert.equal(D.versionOf({ v: 3 }), 3);
  for (const x of [{ v: 0 }, { v: 1.5 }, { v: '1' }, {}, [], null, 'x'])
    assert.equal(D.versionOf(x), null, JSON.stringify(x));
});

test('migrate: runs each step up to the target, and throws when a step is missing', () => {
  const table = { 1: s => ({ ...s, v: 2, a: 1 }), 2: s => ({ ...s, v: 3, b: 2 }) };
  assert.deepEqual(D.migrate({ v: 1 }, table, 3), { v: 3, a: 1, b: 2 });
  assert.deepEqual(D.migrate({ v: 2 }, table, 3), { v: 3, b: 2 });
  assert.deepEqual(D.migrate({ v: 3 }, table, 3), { v: 3 });
  assert.throws(() => D.migrate({ v: 1 }, { 1: s => ({ ...s, v: 2 }) }, 3), /No migration from version 2/);
  assert.deepEqual(D.migrate({ v: D.VERSION, x: 1 }), { v: D.VERSION, x: 1 }); // the app's own table: nothing to do yet
});

test('normalize: clean data comes back unchanged, unknown fields and key order kept', () => {
  const st = { ...fresh(), extra: { keep: true } };
  st.sessions = [sess('s1', '2026-12-01', [{ ex: 'Back squat', sets: [[40, 8, 'note']], raw: '40x8' }])];
  st.body = [{ date: '2026-12-01', weight: 80, waist: 85, protein: true }];
  const r = D.normalize(structuredClone(st), fresh());
  assert.equal(r.ok, true);
  assert.deepEqual(r.dropped, {});
  assert.equal(JSON.stringify(r.state), JSON.stringify(st));
});

test("normalize: refuses what isn't usable data at all", () => {
  assert.deepEqual(D.normalize(null, fresh()), { ok: false, reason: 'not an object' });
  assert.deepEqual(D.normalize({ v: 2, sessions: [] }, fresh()), { ok: false, reason: 'wrong version' });
  assert.deepEqual(D.normalize({ v: 1 }, fresh()), { ok: false, reason: 'no sessions list' });
});

test('normalize: fills missing parts from the defaults and drops backup labels', () => {
  const r = D.normalize(
    { v: 1, sessions: [], app: 'gymlog', exportedAt: '2026-12-01T10:00:00Z', settings: { bar: 15 } },
    fresh(),
  );
  assert.equal(r.ok, true);
  assert.equal('app' in r.state || 'exportedAt' in r.state, false);
  assert.deepEqual(r.state.settings, { bar: 15, target: 4, protein: 130, key: fresh().settings.key });
  assert.deepEqual(r.state.plan, fresh().plan);
  assert.deepEqual(r.state.exercises, fresh().exercises);
  assert.deepEqual([r.state.body, r.state.draft], [[], null]);
});

test("normalize: leaves out records it can't use and counts them", () => {
  const r = D.normalize(
    {
      v: 1,
      sessions: [
        sess('a', '2026-12-01', [{ ex: 'Squat', sets: [[40, 8], ['x', 8], [40]] }, { sets: [] }]),
        sess('a', '2026-12-02'), // same id: renamed, not dropped
        { id: 'c', date: 'yesterday', entries: [] },
        'junk',
      ],
      body: [{ date: '2026-12-01', weight: '80.5', waist: -1 }, { date: 'x' }],
      plan: [
        {
          name: 'A',
          items: [
            { ex: 'Squat', sets: 3, min: 10, max: 8 },
            { ex: 'Curl', sets: 0, min: 8, max: 12 },
          ],
        },
        { items: [] },
      ],
      exercises: {
        Squat: { muscle: 'Legs', type: 'barbell', inc: 'x' },
        Curl: { muscle: 'Biceps', type: 'kg', inc: '1.25' },
        '': {},
        Bad: 5,
      },
      settings: { bar: -5, target: '3', key: ['Squat', 7, ''] },
      draft: {
        made: '2026-12-01',
        date: '2026-12-01',
        name: 'A',
        items: [{ ex: 'Squat', min: 8, max: 12, sets: [{ w: 'heavy', r: 8 }] }],
      },
    },
    fresh(),
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.dropped, {
    sets: 2,
    entries: 1,
    sessions: 2,
    body: 1,
    planItems: 1,
    workouts: 1,
    exercises: 2,
    draft: 1,
  });
  assert.deepEqual(
    r.state.sessions.map(s => s.id),
    ['a', 'a-2'],
  );
  assert.deepEqual(r.state.sessions[0].entries, [{ ex: 'Squat', sets: [[40, 8]] }]);
  assert.deepEqual(r.state.body, [{ date: '2026-12-01', weight: 80.5, waist: null, protein: false }]);
  assert.deepEqual(r.state.plan, [{ name: 'A', items: [{ ex: 'Squat', sets: 3, min: 10, max: 10 }] }]);
  assert.deepEqual(r.state.exercises, {
    Squat: { muscle: 'Other', type: 'barbell' },
    Curl: { muscle: 'Biceps', type: 'kg', inc: 1.25 },
  });
  assert.deepEqual(r.state.settings, { bar: 20, target: 3, key: ['Squat'], protein: 130 });
  assert.equal(r.state.draft, null);
});

test('normalize: a usable workout in progress is kept whole', () => {
  const draft = {
    made: '2026-12-01',
    date: '2026-12-01',
    name: 'A',
    editId: 's1',
    items: [
      {
        ex: 'Squat',
        min: 8,
        max: 12,
        note: 'x',
        sets: [
          { w: null, r: 8, done: false },
          { w: '40', r: 8, done: true },
        ],
      },
    ],
  };
  const r = D.normalize({ v: 1, sessions: [], draft }, fresh());
  assert.deepEqual(r.dropped, {});
  assert.deepEqual(r.state.draft.items[0].sets, [
    { w: null, r: 8, done: false },
    { w: 40, r: 8, done: true },
  ]);
  assert.equal(r.state.draft.editId, 's1');
});

test("cleanHistory: adds only sessions it doesn't have, with ids that don't clash", () => {
  const list = [
    sess('a', '2026-12-01'),
    sess('b', '2026-12-02'),
    { date: '2026-12-03', entries: [] },
    { id: 'x', date: 'bad' },
  ];
  const r = D.cleanHistory(list, ['a', 's-2026-12-03']);
  assert.deepEqual(
    r.sessions.map(s => s.id),
    ['b', 's-2026-12-03-2'],
  );
  assert.deepEqual(r.dropped, { sessions: 1 });
  assert.equal(r.skipped, 1);
  assert.deepEqual(
    D.cleanHistory(list, ['a', 'b', 's-2026-12-03', 'x']).sessions.map(s => s.id),
    ['s-2026-12-03-2'],
  );
  assert.deepEqual(D.cleanHistory('nope', []), { sessions: [], dropped: {}, skipped: 0 });
});

test('cleanExerciseMap: exercise definitions from a history file', () => {
  assert.deepEqual(D.cleanExerciseMap({ Dip: { muscle: 'Triceps', type: 'bw' }, X: null }), {
    exercises: { Dip: { muscle: 'Triceps', type: 'bw' } },
    dropped: { exercises: 1 },
  });
  assert.deepEqual(D.cleanExerciseMap(undefined), { exercises: {}, dropped: {} });
});

test('fileKind: backup, history, newer or not ours', () => {
  for (const [obj, kind] of [
    [{ v: 1, sessions: [] }, 'backup'],
    [{ app: 'gymlog', v: 1, sessions: [] }, 'backup'],
    [{ app: 'gymlog', v: 9, sessions: [] }, 'newer'],
    [{ format: 'gymlog-history', sessions: [] }, 'history'],
    [{ app: 'other', v: 1, sessions: [] }, null],
    [{ v: 1 }, null],
    [[], null],
    ['text', null],
  ])
    assert.equal(D.fileKind(obj), kind, JSON.stringify(obj));
});

test('droppedCount and describeDropped: totals and words, biggest things first', () => {
  assert.equal(D.droppedCount({ sets: 2, sessions: 1 }), 3);
  assert.equal(D.droppedCount(undefined), 0);
  assert.equal(D.describeDropped({ sets: 2, sessions: 1 }), '1 session and 2 sets');
  assert.equal(D.describeDropped({ body: 1, sets: 1, entries: 3 }), '3 exercise entries, 1 set and 1 body entry');
  assert.equal(D.describeDropped({ draft: 1 }), 'the workout in progress');
  assert.equal(D.describeDropped({ widgets: 2 }), '2 widgets');
  assert.equal(D.describeDropped({}), '');
});
