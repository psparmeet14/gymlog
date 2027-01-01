import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../src/core/data.js';
import { fresh } from '../../src/core/defaults.js';

const sess = (id, date, entries = []) => ({ id, date, name: 'Upper body 1', entries });

test('VERSION and MUSCLES', () => {
  assert.equal(D.VERSION, 6);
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
  assert.deepEqual(D.migrate({ v: D.VERSION, x: 1 }), { v: D.VERSION, x: 1 }); // the app's own table: already current
});

test('migration 1 → 2: known exercises get their helper muscles, everything else is untouched', () => {
  const v1 = {
    v: 1,
    settings: { bar: 15, target: 3, protein: 120, key: ['Back squat'] },
    exercises: {
      'Barbell bench press': { muscle: 'Chest', type: 'barbell', inc: 1.25 },
      'Back squat': { muscle: 'Quads', type: 'barbell' },
      Deadlift: { muscle: 'Back', type: 'barbell' }, // filed under Back already, so it isn't its own helper
      'Leg curl': { muscle: 'Hamstrings & glutes', type: 'plates' },
      'My press': { muscle: 'Chest', type: 'kg' },
    },
    plan: [{ name: 'A', items: [{ ex: 'Back squat', sets: 3, min: 6, max: 10 }] }],
    sessions: [sess('s1', '2026-12-01', [{ ex: 'Back squat', sets: [[40, 8]] }])],
    body: [{ date: '2026-12-01', weight: 80, waist: 85, protein: true }],
    draft: null,
    extra: { keep: true },
  };
  const before = structuredClone(v1);
  const v2 = D.migrate(v1, D.MIGRATIONS, 2);
  assert.deepEqual(v1, before); // the old data isn't changed in place
  assert.deepEqual(v2, {
    ...before,
    v: 2,
    exercises: {
      'Barbell bench press': { muscle: 'Chest', type: 'barbell', inc: 1.25, also: ['Triceps'] },
      'Back squat': { muscle: 'Quads', type: 'barbell', also: ['Hamstrings & glutes'] },
      Deadlift: { muscle: 'Back', type: 'barbell' },
      'Leg curl': { muscle: 'Hamstrings & glutes', type: 'plates' },
      'My press': { muscle: 'Chest', type: 'kg' },
    },
  });
});

test('migrations: the exercises and settings the app came with in version 1 become exactly the current ones', () => {
  const v1 = fresh();
  v1.v = 1;
  delete v1.exercises['Romanian deadlift'];
  for (const k of ['addWeight', 'sound', 'awake', 'goal', 'sex', 'age', 'height', 'daily']) delete v1.settings[k];
  for (const e of Object.values(v1.exercises)) delete e.also;
  assert.deepEqual(D.migrate(v1), fresh());
});

test("migration 1 → 2: copes with exercises that aren't usable", () => {
  assert.deepEqual(D.migrate({ v: 1, sessions: [] }, D.MIGRATIONS, 2), { v: 2, sessions: [] });
  assert.deepEqual(D.migrate({ v: 1, exercises: [1] }, D.MIGRATIONS, 2), { v: 2, exercises: [1] });
  assert.deepEqual(D.migrate({ v: 1, exercises: { 'Back squat': 5 } }, D.MIGRATIONS, 2), {
    v: 2,
    exercises: { 'Back squat': 5 },
  });
});

test('migration 2 → 3: adds the progression setting and Romanian deadlift, and leaves the plan and history alone', () => {
  const v2 = {
    v: 2,
    settings: { bar: 15, target: 3, protein: 120, key: ['Back squat'] },
    exercises: { 'Back squat': { muscle: 'Quads', type: 'barbell', also: ['Hamstrings & glutes'] } },
    plan: [{ name: 'A', items: [{ ex: 'Back squat', sets: 3, min: 6, max: 10 }] }],
    sessions: [sess('s1', '2026-12-01', [{ ex: 'Back squat', sets: [[40, 8]] }])],
    body: [{ date: '2026-12-01', weight: 80, waist: 85, protein: true }],
    draft: null,
    extra: { keep: true },
  };
  const before = structuredClone(v2);
  const v3 = D.migrate(v2, D.MIGRATIONS, 3);
  assert.deepEqual(v2, before);
  assert.deepEqual(v3, {
    ...before,
    v: 3,
    settings: { ...before.settings, addWeight: 'all' }, // how it worked before
    exercises: {
      ...before.exercises,
      'Romanian deadlift': { muscle: 'Hamstrings & glutes', type: 'barbell', also: ['Back'] },
    },
  });
});

test('migration 2 → 3: keeps a Romanian deadlift the person already has, whatever the capitals', () => {
  const exercises = { 'romanian Deadlift': { muscle: 'Hamstrings & glutes', type: 'kg' } };
  assert.deepEqual(D.migrate({ v: 2, exercises }, D.MIGRATIONS, 3).exercises, exercises);
});

test("migration 2 → 3: copes with parts that aren't usable", () => {
  assert.deepEqual(D.migrate({ v: 2, sessions: [] }, D.MIGRATIONS, 3), { v: 3, sessions: [] });
  assert.deepEqual(D.migrate({ v: 2, settings: 5, exercises: [1] }, D.MIGRATIONS, 3), {
    v: 3,
    settings: 5,
    exercises: [1],
  });
});

test('migration 3 → 4: sound and keeping the screen on start switched on, and nothing else changes', () => {
  const v3 = {
    v: 3,
    settings: { bar: 15, target: 3, protein: 120, key: ['Back squat'], addWeight: 'first' },
    exercises: { 'Back squat': { muscle: 'Quads', type: 'barbell' } },
    plan: [{ name: 'A', items: [{ ex: 'Back squat', sets: 3, min: 6, max: 10 }] }],
    sessions: [{ ...sess('s1', '2026-12-01', [{ ex: 'Back squat', sets: [[40, 8]] }]), easy: true }],
    body: [{ date: '2026-12-01', weight: 80, waist: 85, protein: true }],
    draft: null,
    extra: { keep: true },
  };
  const before = structuredClone(v3),
    v4 = D.migrate(v3, undefined, 4);
  assert.deepEqual(v3, before);
  assert.deepEqual(v4, { ...before, v: 4, settings: { ...before.settings, sound: true, awake: true } });
  assert.deepEqual(D.migrate({ v: 3, settings: 5 }, undefined, 4), { v: 4, settings: 5 });
});

test('migration 4 → 5: the goal and the calculator answers start empty, and nothing else changes', () => {
  const v4 = {
    v: 4,
    settings: { bar: 15, target: 3, protein: 120, key: ['Back squat'], addWeight: 'first', sound: false, awake: true },
    exercises: { 'Back squat': { muscle: 'Quads', type: 'barbell' } },
    plan: [{ name: 'A', items: [{ ex: 'Back squat', sets: 3, min: 6, max: 10 }] }],
    sessions: [{ ...sess('s1', '2026-12-01', [{ ex: 'Back squat', sets: [[40, 8]] }]), easy: true }],
    body: [{ date: '2026-12-01', weight: 80, waist: 85, protein: true }],
    draft: null,
    extra: { keep: true },
  };
  const before = structuredClone(v4),
    v5 = D.migrate(v4, D.MIGRATIONS, 5);
  assert.deepEqual(v4, before);
  assert.deepEqual(v5, {
    ...before,
    v: 5,
    settings: { ...before.settings, goal: null, sex: null, age: null, height: null, daily: 'sit' },
  });
  assert.deepEqual(D.migrate({ v: 4, settings: 5 }, undefined, 5), { v: 5, settings: 5 });
});

test('migration 5 → 6: records get an edit time that is not known, with no delete markers, and nothing else changes', () => {
  const v5 = {
    v: 5,
    settings: fresh().settings,
    exercises: { 'Back squat': { muscle: 'Quads', type: 'barbell' } },
    plan: [{ name: 'A', items: [{ ex: 'Back squat', sets: 3, min: 6, max: 10 }] }],
    sessions: [{ ...sess('s1', '2026-12-01', [{ ex: 'Back squat', sets: [[40, 8]] }]), easy: true }],
    body: [{ date: '2026-12-01', weight: 80, waist: 85, protein: true }],
    draft: null,
    extra: { keep: true },
  };
  const before = structuredClone(v5),
    v6 = D.migrate(v5);
  assert.deepEqual(v5, before);
  assert.deepEqual(v6, {
    ...before,
    v: 6,
    sessions: [{ ...before.sessions[0], updatedAt: 0 }],
    body: [{ ...before.body[0], updatedAt: 0 }],
    deleted: { sessions: {}, body: {} },
    edited: { plan: 0, exercises: 0, settings: 0, versions: 0 },
    versions: {},
  });
  assert.deepEqual(D.normalize(structuredClone(v6), fresh()), { ok: true, state: v6, dropped: {} });
  // Parts that aren't usable are left for normalize to judge.
  const odd = D.migrate({ v: 5, sessions: 'x', body: [7] });
  assert.deepEqual([odd.sessions, odd.body], ['x', [7]]);
  assert.equal('body' in D.migrate({ v: 5, sessions: [] }), false);
});

test('normalize: edit times, delete markers and other versions are kept when they make sense', () => {
  const clean = more => D.normalize({ v: D.VERSION, sessions: [], ...more }, fresh()).state,
    other = {
      ...sess('ignored', '2026-12-02', [
        {
          ex: 'Squat',
          sets: [
            [50, 5],
            ['x', 1],
          ],
        },
      ]),
      updatedAt: 7,
    };
  // A session's other versions: cleaned, under the session's own id, without versions of their own.
  const [s, plain] = clean({
    sessions: [
      { ...sess('a', '2026-12-01'), updatedAt: '5', versions: [{ ...other, versions: [other] }, { date: 'x' }, 7] },
      { ...sess('b', '2026-12-01'), updatedAt: -1, versions: ['junk'] },
    ],
  }).sessions;
  assert.equal(s.updatedAt, 5);
  assert.deepEqual(s.versions, [{ ...other, id: 'a', entries: [{ ex: 'Squat', sets: [[50, 5]] }] }]);
  assert.deepEqual([plain.updatedAt, 'versions' in plain], [0, false]);
  const [b] = clean({
    body: [{ date: '2026-12-01', weight: 80, waist: null, protein: true, versions: [{ weight: '81' }, null] }],
  }).body;
  assert.deepEqual(b.versions, [{ date: '2026-12-01', weight: 81, waist: null, protein: false, updatedAt: 0 }]);

  const st = clean({
    deleted: { sessions: { s1: 5, s2: 'x', s3: '6' }, body: 7 },
    edited: { plan: 5, settings: 'x' },
    versions: {
      plan: [{ name: 'A', items: [] }, 7],
      exercises: { Squat: { muscle: 'Legs', type: 'x' } },
      settings: { bar: -1, protein: 150 },
    },
  });
  assert.deepEqual(st.deleted, { sessions: { s1: 5, s3: 6 }, body: {} });
  assert.deepEqual(st.edited, { plan: 5, exercises: 0, settings: 0, versions: 0 });
  assert.deepEqual(st.versions, {
    plan: [{ name: 'A', items: [] }],
    exercises: { Squat: { muscle: 'Other', type: 'kg' } },
    settings: { bar: 20, protein: 150 }, // only the settings it names
  });
  for (const junk of [5, { plan: 1, exercises: 2, settings: 3 }])
    assert.deepEqual(clean({ versions: junk }).versions, {});
});

test('normalize: the goal and the calculator answers are kept when they make sense, and left empty when not', () => {
  const clean = more => D.normalize({ v: D.VERSION, sessions: [], settings: more }, fresh()).state.settings,
    pick = ({ goal, sex, age, height, daily }) => ({ goal, sex, age, height, daily });
  const good = { goal: 'lose', sex: 'female', age: 34, height: 171.5, daily: 'feet' };
  assert.deepEqual(pick(clean(good)), good);
  assert.deepEqual(pick(clean({ age: '34', height: '171.5' })), {
    goal: null,
    sex: null,
    age: 34,
    height: 171.5,
    daily: 'sit',
  });
  assert.deepEqual([clean({ age: 121 }).age, clean({ height: 251 }).height], [null, null]);
  assert.deepEqual([clean({ age: 120 }).age, clean({ height: 250 }).height], [120, 250]);
  for (const bad of ['<img>', -3, 0, {}, true])
    assert.deepEqual(pick(clean({ goal: bad, sex: bad, age: bad, height: bad, daily: bad })), {
      goal: null,
      sex: null,
      age: null,
      height: null,
      daily: 'sit',
    });
});

test('normalize: sound and screen settings are on unless switched off', () => {
  const clean = more => D.normalize({ v: D.VERSION, sessions: [], settings: more }, fresh()).state.settings;
  assert.deepEqual(
    [clean({ sound: false, awake: false }).sound, clean({ sound: false, awake: false }).awake],
    [false, false],
  );
  for (const x of ['no', 0, null, undefined]) assert.equal(clean({ sound: x }).sound, true);
});

test("normalize: a workout's start and rest are kept when they make sense, and left out otherwise", () => {
  const draft = more => ({ made: '2026-12-01', date: '2026-12-01', name: 'A', items: [], ...more });
  const clean = more => D.normalize({ v: D.VERSION, sessions: [], draft: draft(more) }, fresh());
  const good = { started: 1_800_000_000_000, rest: { from: 1_800_000_100_000, secs: 180 } };
  assert.deepEqual(clean(good).state.draft, draft(good));
  for (const bad of [
    { started: 'x' },
    { started: -1 },
    { rest: 5 },
    { rest: { from: 'x', secs: 180 } },
    { rest: { from: 5 } },
  ]) {
    assert.deepEqual(clean(bad).state.draft, draft({}), JSON.stringify(bad));
    assert.deepEqual(clean(bad).dropped, {});
  }
});

test('normalize: the progression setting is one of the two', () => {
  const clean = addWeight =>
    D.normalize({ v: D.VERSION, sessions: [], settings: { addWeight } }, fresh()).state.settings;
  assert.equal(clean('first').addWeight, 'first');
  assert.equal(clean('all').addWeight, 'all');
  for (const x of ['soon', 1, null, undefined]) assert.equal(clean(x).addWeight, 'all');
});

test('normalize: the easier mark on sessions and on the workout in progress is true or absent', () => {
  const r = D.normalize(
    {
      v: D.VERSION,
      sessions: [
        { ...sess('a', '2026-12-01'), easy: true },
        { ...sess('b', '2026-12-02'), easy: 'yes' },
      ],
      draft: { made: '2026-12-03', date: '2026-12-03', name: 'A', items: [], easy: 1 },
    },
    fresh(),
  );
  assert.deepEqual(r.dropped, {});
  assert.equal(r.state.sessions[0].easy, true);
  assert.equal('easy' in r.state.sessions[1], false);
  assert.equal('easy' in r.state.draft, false);
});

test('normalize: an easier workout in progress keeps the sets it can go back to, checked like the others', () => {
  const draft = full => ({
    made: '2026-12-01',
    date: '2026-12-01',
    name: 'A',
    easy: true,
    items: [{ ex: 'Squat', min: 6, max: 10, note: '', sets: [{ w: 40, r: 5, done: false }], full }],
  });
  const clean = full => D.normalize({ v: D.VERSION, sessions: [], draft: draft(full) }, fresh());
  const good = [
    { w: 40, r: 9, done: false },
    { w: null, r: 8, done: false },
  ];
  assert.deepEqual(clean(good).state.draft, draft(good));
  assert.deepEqual(clean([{ w: '<img>', r: 8 }]).dropped, { draft: 1 });
  assert.deepEqual(clean('x').dropped, { draft: 1 });
});

test('normalize: helper muscles are known muscles, once each, and never the main one', () => {
  const also = also =>
    D.normalize({ v: D.VERSION, sessions: [], exercises: { X: { muscle: 'Chest', type: 'kg', also } } }, fresh()).state
      .exercises.X;
  assert.deepEqual(also(['Triceps', 'Shoulders']), { muscle: 'Chest', type: 'kg', also: ['Triceps', 'Shoulders'] });
  assert.deepEqual(also(['Triceps', 'Chest', 'Legs', 7, 'Triceps']), {
    muscle: 'Chest',
    type: 'kg',
    also: ['Triceps'],
  });
  assert.deepEqual(also([]), { muscle: 'Chest', type: 'kg', also: [] }); // none, on purpose
  assert.deepEqual(also('Triceps'), { muscle: 'Chest', type: 'kg' });
});

test('normalize: clean data comes back unchanged, unknown fields and key order kept', () => {
  const st = { ...fresh(), extra: { keep: true } };
  st.sessions = [
    { ...sess('s1', '2026-12-01', [{ ex: 'Back squat', sets: [[40, 8, 'note']], raw: '40x8' }]), updatedAt: 5 },
  ];
  st.sessions[0].versions = [{ ...st.sessions[0] }];
  st.body = [{ date: '2026-12-01', weight: 80, waist: 85, protein: true, updatedAt: 6 }];
  const r = D.normalize(structuredClone(st), fresh());
  assert.equal(r.ok, true);
  assert.deepEqual(r.dropped, {});
  assert.equal(JSON.stringify(r.state), JSON.stringify(st));
});

test("normalize: refuses what isn't usable data at all", () => {
  assert.deepEqual(D.normalize(null, fresh()), { ok: false, reason: 'not an object' });
  assert.deepEqual(D.normalize({ v: 1, sessions: [] }, fresh()), { ok: false, reason: 'wrong version' });
  assert.deepEqual(D.normalize({ v: D.VERSION }, fresh()), { ok: false, reason: 'no sessions list' });
});

test('normalize: fills missing parts from the defaults and drops backup labels', () => {
  const r = D.normalize(
    { v: D.VERSION, sessions: [], app: 'gymlog', exportedAt: '2026-12-01T10:00:00Z', settings: { bar: 15 } },
    fresh(),
  );
  assert.equal(r.ok, true);
  assert.equal('app' in r.state || 'exportedAt' in r.state, false);
  assert.deepEqual(r.state.settings, { ...fresh().settings, bar: 15 });
  assert.deepEqual(r.state.plan, fresh().plan);
  assert.deepEqual(r.state.exercises, fresh().exercises);
  assert.deepEqual([r.state.body, r.state.draft], [[], null]);
});

test("normalize: leaves out records it can't use and counts them", () => {
  const r = D.normalize(
    {
      v: D.VERSION,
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
  assert.deepEqual(r.state.body, [{ date: '2026-12-01', weight: 80.5, waist: null, protein: false, updatedAt: 0 }]);
  assert.deepEqual(r.state.plan, [{ name: 'A', items: [{ ex: 'Squat', sets: 3, min: 10, max: 10 }] }]);
  assert.deepEqual(r.state.exercises, {
    Squat: { muscle: 'Other', type: 'barbell' },
    Curl: { muscle: 'Biceps', type: 'kg', inc: 1.25 },
  });
  assert.deepEqual(r.state.settings, {
    bar: 20,
    target: 3,
    key: ['Squat'],
    protein: 130,
    addWeight: 'all',
    sound: true,
    awake: true,
    goal: null,
    sex: null,
    age: null,
    height: null,
    daily: 'sit',
  });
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
  const r = D.normalize({ v: D.VERSION, sessions: [], draft }, fresh());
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
