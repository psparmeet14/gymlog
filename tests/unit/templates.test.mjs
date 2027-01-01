import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, applyTemplate } from '../../src/core/templates.js';
import { plannedSets } from '../../src/core/analysis.js';
import { DEFAULT_EX, fresh } from '../../src/core/defaults.js';
import { normalize } from '../../src/core/data.js';

const [split, full] = TEMPLATES;
const rows = plan => plan.map(p => [p.name, ...p.items.map(i => `${i.ex} ${i.sets} x ${i.min}-${i.max}`)]);

// Copied from Appendix B of docs/ROADMAP.md.
test('Upper/Lower is the one in Appendix B', () => {
  assert.equal(split.name, 'Upper/Lower');
  assert.deepEqual(rows(split.plan), [
    ['Upper body 1', 'Barbell bench press 3 x 4-6', 'Seated machine row 3 x 8-12', 'Incline DB press 3 x 8-12', 'Lateral raise 3 x 10-15', 'Barbell curl 3 x 8-12', 'Hanging knee raise 2 x 8-15'],
    ['Lower body 1', 'Back squat 3 x 4-6', 'Romanian deadlift 3 x 6-8', 'Bulgarian split squat 2 x 8-12', 'Leg curl 3 x 8-12', 'Standing calf raise 3 x 10-15', 'Plank 2 x 45-90'],
    ['Upper body 2', 'Seated DB press 3 x 6-8', 'Pull-ups 3 x 5-10', 'DB bench press 3 x 8-12', 'One-arm DB row 3 x 8-12', 'Lateral raise 2 x 10-15', 'Triceps pushdown 3 x 10-15', 'Face pulls 2 x 12-15'],
    ['Lower body 2', 'Deadlift 3 x 4-6', 'Leg press 3 x 8-12', 'Leg extension 3 x 10-15', 'Leg curl 2 x 8-12', 'Seated calf raise 3 x 10-15', 'Crunches 2 x 12-20'],
  ]); // prettier-ignore
});
test('Full body is the one in Appendix B', () => {
  assert.equal(full.name, 'Full body');
  assert.deepEqual(rows(full.plan), [
    ['Full body A', 'Back squat 3 x 4-6', 'Barbell bench press 3 x 4-6', 'Seated machine row 3 x 8-12', 'Romanian deadlift 3 x 6-8', 'Lateral raise 3 x 10-15', 'Triceps pushdown 2 x 10-15'],
    ['Full body B', 'Deadlift 3 x 4-6', 'Seated DB press 3 x 6-8', 'Pull-ups 3 x 5-10', 'Leg press 3 x 8-12', 'DB bench press 3 x 8-12', 'Barbell curl 2 x 8-12'],
    ['Full body C', 'Bulgarian split squat 3 x 8-12', 'Incline DB press 3 x 8-12', 'One-arm DB row 3 x 8-12', 'Leg curl 3 x 8-12', 'Face pulls 2 x 12-15', 'Standing calf raise 3 x 10-15', 'Hanging knee raise 2 x 8-15'],
  ]); // prettier-ignore
});
test("both give the sets per workout and per muscle in Appendix B's tables", () => {
  const perWorkout = t => t.plan.map(p => p.items.reduce((n, i) => n + i.sets, 0));
  assert.deepEqual([perWorkout(split), perWorkout(full)], [[17, 16, 19, 16], [17, 17, 19]]); // prettier-ignore
  const order = ['Chest', 'Back', 'Shoulders', 'Quads', 'Hamstrings & glutes', 'Biceps', 'Triceps', 'Calves', 'Abs'];
  const direct = (t, n) => {
    const sets = plannedSets(t.plan, fresh().exercises, n);
    return order.map(m => Math.round(sets[m].direct));
  };
  assert.deepEqual(direct(split, 4), [9, 9, 10, 11, 11, 3, 3, 6, 6]);
  assert.deepEqual(direct(split, 3), [7, 7, 8, 8, 8, 2, 2, 5, 5]);
  assert.deepEqual(direct(full, 3), [9, 9, 8, 9, 9, 2, 2, 3, 2]);
});
test('templates only use exercises the app knows', () => {
  for (const t of TEMPLATES) for (const p of t.plan) for (const i of p.items) assert.ok(DEFAULT_EX[i.ex], i.ex);
});

test('applyTemplate: replaces the plan and nothing else', () => {
  const st = fresh();
  st.settings = { ...st.settings, target: 3, addWeight: 'first' };
  st.sessions = [
    {
      id: 'a',
      date: '2026-12-01',
      name: 'Upper body 1',
      entries: [{ ex: 'Back squat', sets: [[40, 6]] }],
      updatedAt: 0,
    },
  ];
  st.body = [{ date: '2026-12-01', weight: 80, waist: 85, protein: true, updatedAt: 0 }];
  const before = structuredClone(st),
    out = applyTemplate(st, full);
  assert.deepEqual(st, before);
  assert.deepEqual(out, { ...before, plan: full.plan });
  assert.deepEqual(normalize(structuredClone(out), fresh()), { ok: true, state: out, dropped: {} });
  out.plan[0].items[0].sets = 9; // its own copy
  assert.equal(full.plan[0].items[0].sets, 3);
});
test("applyTemplate: adds exercises that are missing and uses the person's own spelling and settings", () => {
  const st = fresh();
  delete st.exercises['Leg curl'];
  delete st.exercises['Romanian deadlift'];
  st.exercises['romanian deadlift'] = { muscle: 'Hamstrings & glutes', type: 'kg' };
  const out = applyTemplate(st, split);
  assert.deepEqual(out.exercises['Leg curl'], fresh().exercises['Leg curl']);
  assert.equal('Romanian deadlift' in out.exercises, false);
  assert.equal(out.exercises['romanian deadlift'].type, 'kg');
  assert.equal(out.plan[1].items[1].ex, 'romanian deadlift');
  assert.equal('Leg curl' in st.exercises, false);
});
test('applyTemplate: an untouched workout is made again from the new plan, one under way stays', () => {
  const st = fresh();
  const draft = done => ({
    made: 'x',
    date: 'x',
    name: 'Upper body 1',
    items: [{ ex: 'Back squat', min: 6, max: 10, note: '', sets: [{ w: 40, r: 8, done }] }],
  });
  assert.equal(applyTemplate({ ...st, draft: draft(false) }, split).draft, null);
  assert.deepEqual(applyTemplate({ ...st, draft: draft(true) }, split).draft, draft(true));
});
