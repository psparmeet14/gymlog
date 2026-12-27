import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh, planItem, DEFAULT_EX, DEFAULT_PLAN, DEFAULT_KEY, INC, SET_TARGET } from '../../src/core/defaults.js';
import { normalize, VERSION, MUSCLES } from '../../src/core/data.js';

test('fresh: a valid, empty log with the default plan', () => {
  const st = fresh();
  assert.equal(st.v, VERSION);
  assert.deepEqual([st.sessions, st.body, st.draft], [[], [], null]);
  assert.deepEqual(st.settings, {
    bar: 20,
    target: 4,
    protein: 130,
    key: DEFAULT_KEY,
    addWeight: 'all',
    sound: true,
    awake: true,
    goal: null,
    sex: null,
    age: null,
    height: null,
    daily: 'sit',
  });
  const r = normalize(structuredClone(st), fresh());
  assert.deepEqual([r.ok, r.dropped], [true, {}]);
  assert.equal(JSON.stringify(r.state), JSON.stringify(st));
});

test('fresh: each call is a separate copy', () => {
  const a = fresh(),
    b = fresh();
  a.plan[0].items.pop();
  a.settings.key.pop();
  a.exercises['Back squat'].type = 'kg';
  assert.deepEqual(b.plan, DEFAULT_PLAN);
  assert.deepEqual(b.settings.key, DEFAULT_KEY);
  assert.equal(b.exercises['Back squat'].type, 'barbell');
});

test('the default plan only uses known exercises, and key lifts are in it', () => {
  const planned = new Set(DEFAULT_PLAN.flatMap(w => w.items.map(i => i.ex)));
  for (const ex of planned) assert.ok(DEFAULT_EX[ex], ex);
  for (const ex of DEFAULT_KEY) assert.ok(planned.has(ex), ex);
  for (const [muscle, type, also = []] of Object.values(DEFAULT_EX)) {
    assert.ok(MUSCLES.includes(muscle) && type in INC);
    assert.ok(also.every(m => MUSCLES.includes(m) && m !== muscle));
  }
  assert.equal(SET_TARGET, 10);
});

test('planItem: one exercise of a workout', () => {
  assert.deepEqual(planItem('Leg curl', 3, 8, 12), { ex: 'Leg curl', sets: 3, min: 8, max: 12 });
});
