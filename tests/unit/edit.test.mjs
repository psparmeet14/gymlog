import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  exerciseNameProblem,
  workoutNameProblem,
  renameExercise,
  renameWorkout,
  editExercise,
  moveItem,
} from '../../src/core/edit.js';
import { fresh } from '../../src/core/defaults.js';
import { normalize } from '../../src/core/data.js';
import { indexSessions } from '../../src/core/analysis.js';
import { nextPlan } from '../../src/core/progression.js';

const sess = (id, date, name, ...exs) => ({
  id,
  date,
  name,
  entries: exs.map(ex => ({ ex, sets: [[40, 8]] })),
  updatedAt: 0,
});
/** The default plan with four sessions, one of them with an exercise that has no definition, and a workout in progress. */
function state() {
  const st = fresh();
  st.sessions = [
    sess('a', '2026-12-01', 'Upper body 1', 'Barbell bench press', 'Seated machine row'),
    sess('b', '2026-12-03', 'Lower body 1', 'Back squat'),
    sess('c', '2026-12-05', 'Upper body 2', 'Barbell bench press', 'Old press'),
    sess('d', '2026-12-07', 'Upper body 1', 'Barbell bench press'),
  ];
  st.draft = {
    made: '2026-12-08',
    date: '2026-12-08',
    name: 'Upper body 1',
    items: [{ ex: 'Barbell bench press', min: 6, max: 10, note: 'x', sets: [{ w: 40, r: 9, done: true }] }],
  };
  return st;
}
const count = (st, name) => JSON.stringify(st).split(JSON.stringify(name)).length - 1;

test('renameExercise: history, plan, key lifts and the workout in progress follow; nothing else changes', () => {
  const st = state(),
    before = structuredClone(st),
    uses = count(st, 'Barbell bench press');
  const out = renameExercise(st, 'Barbell bench press', 'Bench');
  assert.deepEqual(st, before); // the old state isn't changed in place
  assert.equal(count(out, 'Barbell bench press'), 0);
  assert.equal(count(out, 'Bench'), uses);
  assert.equal(uses, 7); // definition, plan, key lift, 3 sessions, workout in progress
  assert.deepEqual(out.exercises.Bench, st.exercises['Barbell bench press']);
  assert.equal(Object.keys(out.exercises).indexOf('Bench'), 0); // same place in the list
  assert.deepEqual(indexSessions(out.sessions).byEx.Bench, indexSessions(st.sessions).byEx['Barbell bench press']);
  assert.deepEqual(renameExercise(out, 'Bench', 'Barbell bench press'), st); // and back
  assert.deepEqual(normalize(structuredClone(out), fresh()), { ok: true, state: out, dropped: {} });
});

test('renameExercise: works for one that is only in the history, and with no workout in progress', () => {
  const st = { ...state(), draft: null };
  const out = renameExercise(st, 'Old press', 'Machine press');
  assert.equal(out.sessions[2].entries[1].ex, 'Machine press');
  assert.equal(out.draft, null);
});

test('exerciseNameProblem: empty, taken (in any case, or only in the history) or unusable', () => {
  const st = state();
  const p = to => exerciseNameProblem(st, 'Leg curl', to);
  assert.equal(p('Lying leg curl'), null);
  assert.equal(p('Leg curl'), null); // unchanged
  assert.equal(p('LEG CURL'), null); // only the capitals
  assert.equal(p('  '), 'Enter a name.');
  assert.equal(p('Leg press'), 'You already have an exercise called Leg press.');
  assert.equal(p('leg PRESS'), 'You already have an exercise called Leg press.');
  assert.equal(p('Old press'), 'You already have an exercise called Old press.'); // merging two histories can't be undone
  assert.equal(p('__proto__'), "That name can't be used.");
});

test('renameWorkout: past sessions and the workout in progress follow, so the rotation keeps its place', () => {
  const st = state(),
    before = structuredClone(st);
  const out = renameWorkout(st, 0, 'Push');
  assert.deepEqual(st, before);
  assert.equal(out.plan[0].name, 'Push');
  assert.deepEqual(
    out.sessions.map(s => s.name),
    ['Push', 'Lower body 1', 'Upper body 2', 'Push'],
  );
  assert.equal(out.draft.name, 'Push');
  const next = s => nextPlan(s.plan, indexSessions(s.sessions).sorted);
  assert.equal(next(st), 1);
  assert.equal(next(out), 1);
  assert.equal(renameWorkout({ ...st, draft: null }, 1, 'Legs').draft, null);
  assert.equal(renameWorkout(st, 1, 'Legs').draft.name, 'Upper body 1');
});

test('workoutNameProblem: empty or taken by another workout', () => {
  const { plan } = state();
  assert.equal(workoutNameProblem(plan, 0, 'Push'), null);
  assert.equal(workoutNameProblem(plan, 0, 'UPPER BODY 1'), null);
  assert.equal(workoutNameProblem(plan, 0, ''), 'Enter a name.');
  assert.equal(workoutNameProblem(plan, 0, 'lower body 1'), 'You already have a workout called Lower body 1.');
});

test('editExercise: muscle, type, step and helper muscles', () => {
  const st = state();
  const edit = (name, change) => editExercise(st, name, change).exercises[name];
  assert.deepEqual(edit('Leg curl', { muscle: 'Quads', type: 'kg', inc: 1, also: ['Calves', 'Quads'] }), {
    muscle: 'Quads',
    type: 'kg',
    inc: 1,
    also: ['Calves'], // never the main muscle
  });
  // The usual step isn't stored, holds have none, and an exercise without helpers stays without the field.
  assert.deepEqual(edit('Leg curl', { muscle: 'Quads', type: 'kg', inc: 2.5, also: [] }), {
    muscle: 'Quads',
    type: 'kg',
  });
  assert.deepEqual(edit('Leg curl', { muscle: 'Abs', type: 'time', inc: 5, also: [] }), {
    muscle: 'Abs',
    type: 'time',
  });
  // Taking the helpers away is remembered.
  assert.deepEqual(edit('Back squat', { muscle: 'Quads', type: 'barbell', inc: 2.5, also: [] }), {
    muscle: 'Quads',
    type: 'barbell',
    also: [],
  });
  assert.deepEqual(edit('Old press', { muscle: 'Chest', type: 'kg', inc: 2.5, also: ['Triceps'] }), {
    muscle: 'Chest',
    type: 'kg',
    also: ['Triceps'],
  });
  assert.deepEqual(st, state()); // not changed in place
  assert.equal(editExercise(st, 'Leg curl', { muscle: 'Quads', type: 'kg', inc: 2.5, also: [] }).sessions, st.sessions);
});

test('moveItem: one step up or down, and not past the ends', () => {
  const l = ['a', 'b', 'c'];
  assert.deepEqual(moveItem(l, 1, -1), ['b', 'a', 'c']);
  assert.deepEqual(moveItem(l, 1, 1), ['a', 'c', 'b']);
  assert.deepEqual(moveItem(l, 0, -1), l);
  assert.deepEqual(moveItem(l, 2, 1), l);
  assert.deepEqual(l, ['a', 'b', 'c']);
});

test('workoutNameProblem: a new workout (-1) needs a name nobody else has', () => {
  const plan = [{ name: 'Legs', items: [] }];
  assert.equal(workoutNameProblem(plan, -1, 'Arms'), null);
  assert.equal(workoutNameProblem(plan, -1, ' '), 'Enter a name.');
  assert.equal(workoutNameProblem(plan, -1, 'legs'), 'You already have a workout called Legs.');
});

test('renaming reaches what other devices made of the same records', () => {
  const st = state();
  st.sessions[0].versions = [sess('a', '2026-12-01', 'Upper body 1', 'Barbell bench press')];
  st.versions = {
    plan: [{ name: 'Upper body 1', items: [{ ex: 'Barbell bench press', sets: 3, min: 4, max: 6 }] }],
    exercises: { 'Barbell bench press': { muscle: 'Chest', type: 'kg' } },
    settings: { key: ['Deadlift', 'Barbell bench press'] },
  };
  const ex = renameExercise(st, 'Barbell bench press', 'Bench');
  assert.equal(count(ex, 'Barbell bench press'), 0);
  assert.deepEqual(ex.versions.settings.key, ['Deadlift', 'Bench']);
  assert.deepEqual(renameExercise(ex, 'Bench', 'Barbell bench press'), st);
  const w = renameWorkout(st, 0, 'Push');
  assert.deepEqual([w.sessions[0].versions[0].name, w.versions.plan[0].name], ['Push', 'Push']);
  assert.equal(count(w, 'Upper body 1'), 0);
});
