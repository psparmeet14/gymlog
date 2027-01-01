/* Automatic backup and sync: the merge rules in Phase 7 of docs/ROADMAP.md, one by one. Random histories are in sync-random.test.mjs. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from '../../src/core/sync.js';
import { VERSION } from '../../src/core/data.js';
import { fresh } from '../../src/core/defaults.js';
import { renameExercise } from '../../src/core/edit.js';
import { TEMPLATES } from '../../src/core/templates.js';
import { MIN, T, sess, day, account, device, pair, inStep } from './devices.mjs';

const news = more => ({ added: 0, changed: 0, removed: 0, kept: 0, two: 0, parts: false, ...more });

/* ---------- what changed here ---------- */

test('stamp: what changed gets the time, what is gone gets a marker, and the rest is left alone', () => {
  const s = fresh();
  s.sessions = [sess('a', 8, { updatedAt: 1 }), sess('b', 8, { updatedAt: 2 }), sess('c', 8, { updatedAt: 3 })];
  s.body = [{ ...day('2026-12-01', 80), updatedAt: 4 }];
  const before = Y.contents(s);
  assert.equal(Y.stamp(before, s, T).changed, false);
  assert.equal(Y.stamp(before, { ...s, draft: { made: 'x' } }, T).changed, false); // the workout in progress isn't synced

  const next = {
    ...structuredClone(s),
    sessions: [s.sessions[0], sess('b', 9, { updatedAt: 2 }), sess('d', 5)],
    body: [],
    plan: [],
    deleted: { sessions: { d: 7, z: 8 }, body: {} },
  };
  const r = Y.stamp(before, next, T);
  assert.equal(r.changed, true);
  assert.equal(r.dated.sessions[0], s.sessions[0]); // the same object
  assert.deepEqual(
    r.dated.sessions.map(x => [x.id, x.updatedAt]),
    [
      ['a', 1],
      ['b', T],
      ['d', T],
    ],
  );
  assert.deepEqual(r.dated.deleted, { sessions: { c: T, z: 8 }, body: { '2026-12-01': T } }); // d is back
  assert.deepEqual(r.dated.edited, { plan: T, exercises: 0, settings: 0, versions: 0 });
  // A marker keeps the time of the deletion.
  assert.equal(Y.stamp(before, { ...next, deleted: { sessions: { c: 5 }, body: {} } }, T).dated.deleted.sessions.c, 5);
  assert.equal(Y.stamp(before, { ...structuredClone(s), sessions: s.sessions.slice(1) }, T).changed, true);
});

/* ---------- the table ---------- */

test('changed only here: uploaded; changed only there: downloaded', async () => {
  const { phone, laptop } = await pair();
  phone.put(sess('a', 9), sess('b', 5)).weigh(day('2026-12-02', 81));
  assert.deepEqual(await phone.sync(), news());
  assert.deepEqual(await laptop.sync(), news({ added: 2, changed: 1 }));
  assert.deepEqual([laptop.reps('a'), laptop.reps('b'), laptop.s.body.length], [9, 5, 2]);
  inStep(phone, laptop);
  assert.deepEqual(await laptop.sync(), news()); // nothing more to do
  assert.equal(laptop.copies.length, 0);
});

test('changed on both: the newer edit wins and the older one is kept, on whichever side it was', async () => {
  for (const older of ['phone', 'laptop']) {
    const { phone, laptop, later } = await pair(),
      [first, second] = older === 'phone' ? [phone, laptop] : [laptop, phone];
    first.put(sess('a', 9)).weigh(day('2026-12-01', 79));
    later(5);
    second.put(sess('a', 10)).weigh(day('2026-12-01', 78));
    await phone.sync(); // the phone is always first to reach the account
    later(1);
    await laptop.sync();
    await phone.sync();
    assert.deepEqual([phone.reps('a'), laptop.reps('a')], [10, 10]);
    assert.deepEqual([phone.s.body[0].weight, 'versions' in phone.get('a')], [78, false]);
    inStep(phone, laptop);
    assert.equal(laptop.copies.length, 1);
    const { copy, first: joining } = laptop.copies[0];
    assert.deepEqual([copy.sessions[0].entries[0].sets[0][1], copy.body[0].weight, joining], [9, 79, false]);
  }
});

test("can't tell which is newer: both are kept, and picking one settles it everywhere", async () => {
  for (const [why, more, gap] of [
    ['under 5 minutes apart', {}, 4.9],
    ["the laptop's clock is wrong", { laptop: { off: 3 * 60 * MIN } }, 30],
    ["the laptop's clock is slow", { laptop: { off: -2.1 * MIN } }, 30],
  ]) {
    const { phone, laptop, later } = await pair(more);
    phone.put(sess('a', 9));
    later(gap);
    laptop.put(sess('a', 10));
    await phone.sync();
    assert.deepEqual(await laptop.sync(), news({ two: 1 }), why);
    assert.deepEqual(await phone.sync(), news({ changed: 1 }));
    inStep(phone, laptop);
    assert.equal(phone.s.sessions.length, 1); // one session, so it is counted once
    assert.deepEqual([phone.reps('a'), phone.get('a').versions[0].entries[0].sets[0][1]], [9, 10], why);
    later(10);
    phone.edit(s => void (s.sessions[0] = Y.chooseVersion(s.sessions[0], 0)));
    await phone.sync();
    await laptop.sync();
    assert.deepEqual([laptop.reps('a'), 'versions' in laptop.get('a')], [10, false]);
    inStep(phone, laptop);
  }
});

test('where no copy can be kept, both versions stay instead of the newer replacing the older', async () => {
  const { phone, laptop, later } = await pair();
  laptop.canKeep = false;
  for (const [d, n] of /** @type {const} */ ([
    [phone, 9],
    [laptop, 10],
  ])) {
    d.put(sess('a', n)).edit(s => void (s.settings.protein = 100 + n));
    later(60);
  }
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  inStep(phone, laptop);
  const a = phone.get('a');
  assert.deepEqual([a, ...a.versions].map(v => v.entries[0].sets[0][1]).sort(), [10, 9]);
  assert.deepEqual([phone.s.settings.protein, phone.s.versions], [109, { settings: { protein: 110 } }]);
});

test('chooseVersion: the one in front or another, without the rest', () => {
  const rec = { ...sess('a', 8), versions: [sess('a', 9), sess('a', 10)] };
  assert.deepEqual(
    [-1, 0, 1].map(i => Y.chooseVersion(rec, i)),
    [sess('a', 8), sess('a', 9), sess('a', 10)],
  );
});

test('a third version joins the other two, once each', async () => {
  const { server, phone, laptop, later } = await pair(),
    tablet = device(server);
  await tablet.sync();
  for (const [i, d] of [phone, laptop, tablet].entries()) d.put(sess('a', 10 + i));
  for (const d of [phone, laptop, tablet]) await d.sync();
  later(1);
  for (const d of [phone, laptop, tablet]) await d.sync();
  inStep(phone, laptop, tablet);
  const a = phone.get('a');
  assert.deepEqual([a, ...a.versions].map(v => v.entries[0].sets[0][1]).sort(), [10, 11, 12]);
  // The same change made on two devices is no conflict.
  for (const d of [phone, laptop]) d.edit(s => void (s.sessions[0] = Y.chooseVersion(s.sessions[0], -1)));
  await phone.sync();
  assert.deepEqual(await laptop.sync(), news());
});

test('the same day on two devices: weight from one and waist from the other belong together', async () => {
  const { phone, laptop } = await pair();
  phone.weigh(day('2026-12-03', 80.5));
  laptop.weigh(day('2026-12-03', null, 90, true));
  await phone.sync();
  assert.deepEqual(await laptop.sync(), news());
  await phone.sync();
  inStep(phone, laptop);
  const { weight, waist, protein } = phone.s.body.find(b => b.date === '2026-12-03');
  assert.deepEqual([weight, waist, protein], [80.5, 90, true]);
  // Two different weights are two versions, and a later waist doesn't hide that.
  phone.weigh(day('2026-12-04', 80));
  laptop.weigh(day('2026-12-04', 81));
  await phone.sync();
  assert.equal((await laptop.sync()).two, 1);
  assert.deepEqual(
    laptop.s.body.find(b => b.date === '2026-12-04').versions.map(v => v.weight),
    [81],
  );
  for (const k of ['weight', 'waist']) {
    const a = await pair();
    a.phone.weigh({ ...day('2026-12-05', 80, 90), [k]: 70 });
    a.laptop.weigh(day('2026-12-05', 80, 90));
    await a.phone.sync();
    assert.equal((await a.laptop.sync()).two, 1, k);
  }
});

test('deleted here, unchanged there: deleted everywhere, and the marker is dropped once it has arrived', async () => {
  const { server, phone, laptop } = await pair();
  phone.remove('a').edit(s => void (s.body = []));
  assert.ok(phone.s.deleted.sessions.a);
  await phone.sync();
  assert.deepEqual(phone.s.deleted, { sessions: {}, body: {} });
  assert.deepEqual(await laptop.sync(), news({ removed: 2 }));
  assert.deepEqual([laptop.s.sessions, laptop.s.body], [[], []]);
  inStep(phone, laptop);
  const gone = server.docs.get('sessions/a');
  assert.deepEqual([gone.deleted, gone.json], [true, '']); // nothing of it stays in the account
  // Undo after the deletion was sent, and deleted once more: the account knows already.
  phone.put(sess('a', 8)).remove('a');
  assert.deepEqual(Y.changes(phone.s, phone.memo.base), []);
  phone.put(sess('a', 8));
  await phone.sync();
  assert.deepEqual(await laptop.sync(), news({ added: 1 }));
  inStep(phone, laptop);
});

test('deleted on both devices: gone, and nothing is said about it', async () => {
  const { phone, laptop } = await pair();
  phone.remove('a');
  laptop.remove('a');
  await phone.sync();
  assert.deepEqual(await laptop.sync(), news());
  inStep(phone, laptop);
  assert.deepEqual(laptop.s.deleted.sessions, {});
});

test('deleted on one device but changed on the other: the change stays, whichever is newer', async () => {
  for (const deleter of ['phone', 'laptop'])
    for (const first of ['delete', 'change']) {
      const { phone, laptop, later } = await pair(),
        [d, c] = deleter === 'phone' ? [phone, laptop] : [laptop, phone];
      if (first === 'delete') d.remove('a');
      else c.put(sess('a', 9));
      later(60);
      if (first === 'delete') c.put(sess('a', 9));
      else d.remove('a');
      await phone.sync();
      assert.equal((await laptop.sync()).kept, 1);
      await phone.sync();
      assert.deepEqual([phone.reps('a'), laptop.reps('a')], [9, 9], `${deleter} deletes, ${first} first`);
      inStep(phone, laptop);
      assert.deepEqual(laptop.s.deleted.sessions, {});
    }
});

test('missing but never deleted: downloaded again, not deleted', async () => {
  for (const everything of [false, true]) {
    const { server, phone, laptop } = await pair();
    phone.put(...Array.from({ length: 9 }, (_, i) => sess(`m${i}`, i + 1)));
    await phone.sync();
    phone.lose(everything);
    assert.equal(phone.s.sessions.length, 0);
    assert.equal((await phone.sync()).added, 11);
    await laptop.sync();
    inStep(phone, laptop);
    assert.equal(
      [...server.docs.values()].some(d => d.deleted),
      false,
    );
    // Changed there in the meantime makes no difference.
    phone.lose(everything);
    laptop.put(sess('m1', 99));
    await laptop.sync();
    await phone.sync();
    assert.equal(phone.reps('m1'), 99);
    inStep(phone, laptop);
  }
  // The plan and settings this device lost come back too: the defaults it starts from don't count as a change.
  for (const everything of [false, true]) {
    const { phone, laptop } = await pair();
    phone.edit(s => {
      s.plan = structuredClone(TEMPLATES[1].plan);
      s.settings.protein = 175;
    });
    await phone.sync();
    phone.lose(everything);
    await phone.sync();
    await laptop.sync();
    inStep(phone, laptop);
    assert.deepEqual([phone.s.plan, phone.s.settings.protein], [TEMPLATES[1].plan, 175]);
  }
  // One missing session and nothing new there.
  const { phone, laptop } = await pair();
  const { memo } = phone;
  phone.lose(false);
  assert.equal(memo.since !== null, true);
  assert.equal((await phone.sync()).added, 2);
  inStep(phone, laptop);
});

test('first sign-in with data on both sides: a copy first, then both together', async () => {
  const { server, phone } = await pair();
  const tablet = device(server).put(sess('a', 8), sess('t', 5)).weigh(day('2026-12-01', 80), day('2026-12-09', 79));
  const before = structuredClone(tablet.s);
  phone.put(sess('b', 6));
  await phone.sync();
  assert.deepEqual(await tablet.sync(), news({ added: 1 }));
  assert.deepEqual(tablet.copies, [{ copy: before, first: true }]);
  await phone.sync();
  assert.deepEqual(phone.s.sessions.map(s => s.id).sort(), ['a', 'b', 't']);
  inStep(phone, tablet);
});

test('first sign-in never deletes: a marker from before it gives way, and so does one in the account', async () => {
  const { server, phone } = await pair();
  phone.put(sess('b', 6));
  await phone.sync();
  phone.remove('b');
  await phone.sync();
  const tablet = device(server).put(sess('a', 8), sess('b', 6)).remove('a');
  assert.deepEqual(await tablet.sync(), news({ added: 1 })); // the weight; nothing to report about a and b
  await phone.sync();
  assert.deepEqual(tablet.s.sessions.map(s => s.id).sort(), ['a', 'b']);
  inStep(phone, tablet);
});

test('signing in to an empty account uploads everything, in parts, and needs no copy', async () => {
  const server = account(),
    phone = device(server);
  const sent = [];
  const push = server.push;
  server.push = function (c) {
    sent.push(c.length);
    return push.call(this, c);
  };
  phone.put(...Array.from({ length: 450 }, (_, i) => sess(`s${i}`, i + 1)));
  await phone.sync();
  assert.deepEqual(sent, [200, 200, 51]);
  assert.equal(server.docs.size, 451);
  assert.equal(phone.copies.length, 0);
});

test('first sign-in: a plan, setting or exercise nobody touched gives way to one somebody made', async () => {
  const mine = [{ name: 'Mine', items: [{ ex: 'Back squat', sets: 3, min: 4, max: 6 }] }];
  for (const who of ['phone', 'tablet']) {
    const server = account(),
      phone = device(server),
      tablet = device(server);
    const change = s => {
      s.plan = structuredClone(mine);
      s.settings.protein = 175;
      s.exercises['Back squat'].inc = 5;
      s.exercises.Mine = { muscle: 'Abs', type: 'bw' };
    };
    (who === 'phone' ? phone : tablet).edit(change);
    await phone.sync();
    await tablet.sync();
    await phone.sync();
    inStep(phone, tablet);
    const { plan, settings, exercises, versions } = phone.s;
    assert.deepEqual([plan, settings.protein, exercises['Back squat'].inc, versions], [mine, 175, 5, {}], who);
    assert.ok(exercises.Mine);
  }
});

test("first sign-in with different plans: the account's is used, and this device's can be used instead", async () => {
  const { server, phone, later } = await pair(),
    theirs = structuredClone(TEMPLATES[0].plan),
    mine = structuredClone(TEMPLATES[1].plan);
  const own = (plan, protein, type) => s => {
    s.plan = structuredClone(plan);
    s.settings.protein = protein;
    s.exercises['Leg press'].type = type;
  };
  phone.edit(own(theirs, 150, 'plates'));
  await phone.sync();
  later(600);
  const tablet = device(server).edit(own(mine, 175, 'barbell')); // newer, but still not this device's to decide
  const got = await tablet.sync();
  assert.equal(got.parts, true);
  await phone.sync();
  inStep(phone, tablet);
  assert.deepEqual([tablet.s.plan, tablet.s.settings.protein], [theirs, 150]);
  assert.deepEqual(tablet.s.versions, {
    plan: mine,
    settings: { protein: 175 },
    exercises: { 'Leg press': { ...fresh().exercises['Leg press'], type: 'barbell' } },
  });
  const used = Y.chooseParts(tablet.s, true),
    left = Y.chooseParts(tablet.s, false);
  assert.deepEqual([used.plan, used.settings.protein, used.exercises['Leg press'].type], [mine, 175, 'barbell']);
  assert.deepEqual([left.plan, left.settings.protein, left.versions, used.versions], [theirs, 150, {}, {}]);
  assert.deepEqual(Y.chooseParts({ ...tablet.s, versions: {} }, true).plan, theirs);
  tablet.edit(() => used);
  await tablet.sync();
  await phone.sync();
  inStep(phone, tablet);
  assert.deepEqual(phone.s.plan, mine);
});

test('plan, exercises and settings merge separately, and settings one by one', async () => {
  const { phone, laptop } = await pair();
  phone.edit(s => {
    s.settings.sound = false;
    s.exercises.A = { muscle: 'Abs', type: 'bw' };
  });
  laptop.edit(s => {
    s.settings.protein = 160;
    s.plan.pop();
    s.exercises.B = { muscle: 'Back', type: 'kg' };
  });
  await phone.sync();
  assert.deepEqual(await laptop.sync(), news({ parts: true }));
  await phone.sync();
  inStep(phone, laptop);
  const { settings, plan, exercises, versions } = phone.s;
  assert.deepEqual([settings.sound, settings.protein, plan.length, versions], [false, 160, 3, {}]);
  assert.ok(exercises.A && exercises.B);
  assert.equal(laptop.copies.length + phone.copies.length, 0);
});

test('the same setting or the plan changed on both: the newer wins and the older is kept; too close: both are', async () => {
  for (const [older, newerOne] of [
    ['phone', 'laptop'],
    ['laptop', 'phone'],
  ]) {
    const p = await pair();
    const change = n => s => {
      s.settings.protein = 100 + n;
      s.settings.bar = 15;
      s.plan[0].items[0].sets = n;
      s.exercises['Leg curl'].inc = n;
    };
    p[older].edit(change(1));
    p.later(10);
    p[newerOne].edit(change(2));
    await p.phone.sync();
    await p.laptop.sync();
    await p.phone.sync();
    inStep(p.phone, p.laptop);
    const read = s => [s.settings.protein, s.plan[0].items[0].sets, s.exercises['Leg curl'].inc, s.settings.bar];
    assert.deepEqual([read(p.phone.s), p.phone.s.versions], [[102, 2, 2, 15], {}]);
    assert.deepEqual(
      p.laptop.copies.map(c => read(c.copy)),
      [[101, 1, 1, 15]],
      older,
    );
  }
  const { phone, laptop } = await pair();
  phone.edit(s => void (s.settings.protein = 111));
  laptop.edit(s => void (s.settings.protein = 112));
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  inStep(phone, laptop);
  assert.deepEqual([phone.s.settings.protein, phone.s.versions], [111, { settings: { protein: 112 } }]);
});

test('a second disagreement keeps the versions still waiting for an answer', async () => {
  const { phone, laptop, later } = await pair();
  for (const n of [1, 2]) {
    phone.edit(s => void (s.settings.protein = 100 + n));
    laptop.edit(s => void (s.settings.protein = 200 + n));
    await phone.sync();
    await laptop.sync();
    await phone.sync();
    inStep(phone, laptop);
    later(60);
  }
  assert.deepEqual([phone.s.settings.protein, phone.s.versions.settings.protein], [102, 202]);
  const kept = [...phone.copies, ...laptop.copies].map(c => c.copy.versions.settings?.protein);
  assert.ok(kept.includes(201), String(kept));
  // Answered differently on two devices at once.
  phone.edit(s => Y.chooseParts(s, true));
  laptop.edit(s => void (s.versions.settings.protein = 205));
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  inStep(phone, laptop);
  // Both changed what is waiting.
  phone.edit(s => void (s.versions = { settings: { bar: 15 } }));
  laptop.edit(s => void (s.versions = { settings: { bar: 10 } }));
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  inStep(phone, laptop);
  assert.ok(laptop.copies.some(c => c.copy.versions.settings?.bar === 10));
});

test('renamed on one device while the other logs the old name: the definition stays as long as it is used', async () => {
  const { phone, laptop } = await pair();
  phone.edit(s => renameExercise(s, 'Back squat', 'Squat'));
  laptop.put(sess('b', 5));
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  inStep(phone, laptop);
  assert.deepEqual(phone.s.exercises.Squat, phone.s.exercises['Back squat']);
  assert.equal(phone.get('a').entries[0].ex, 'Squat');
  // Renamed and logged nowhere else: the old name is gone everywhere.
  const other = await pair();
  other.phone.edit(s => renameExercise(s, 'Back squat', 'Squat'));
  await other.phone.sync();
  await other.laptop.sync();
  assert.equal('Back squat' in other.laptop.s.exercises, false);
  inStep(other.phone, other.laptop);
});

test('an exercise renamed here and changed there stays', async () => {
  const { phone, laptop } = await pair();
  phone.edit(s => void delete s.exercises['Romanian deadlift']);
  laptop.edit(s => void (s.exercises['Romanian deadlift'].muscle = 'Other'));
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  inStep(phone, laptop);
  assert.equal(phone.s.exercises['Romanian deadlift'].muscle, 'Other');
});

test('a restored backup wins: what it lacks is deleted everywhere, and the other device keeps a copy of many', async () => {
  const { phone, laptop, later } = await pair();
  const backup = structuredClone(phone.s);
  phone.put(...Array.from({ length: 5 }, (_, i) => sess(`n${i}`, i + 1)), sess('a', 20));
  await phone.sync();
  await laptop.sync();
  later(60);
  phone.edit(() => structuredClone(backup));
  await phone.sync();
  assert.deepEqual(await laptop.sync(), news({ changed: 1, removed: 5 }));
  inStep(phone, laptop);
  assert.deepEqual([laptop.reps('a'), laptop.s.sessions.length], [8, 1]);
  assert.equal(laptop.copies[0].copy.sessions.length, 6);
});

test('four deletions from another device need no copy', async () => {
  const { phone, laptop } = await pair();
  phone.put(...Array.from({ length: 4 }, (_, i) => sess(`n${i}`, i + 1)));
  await phone.sync();
  await laptop.sync();
  phone.edit(s => void (s.sessions = [s.sessions[0]]));
  await phone.sync();
  assert.equal((await laptop.sync()).removed, 4);
  assert.equal(laptop.copies.length, 0);
});

test('versions are listed once, and the merged record has the later time', () => {
  const there = rec => ({
      sessions: new Map([['a', { rec, deleted: false, time: 'x' }]]),
      body: new Map(),
      profile: null,
    }),
    state = s => ({ ...fresh(), sessions: [s] }),
    at = T + MIN;
  const theirs = sess('a', 1, { updatedAt: T, versions: [sess('a', 2), sess('a', 3)] }),
    mine = sess('a', 2, { updatedAt: at, versions: [sess('a', 1), sess('a', 4), sess('a', 3)] });
  const [s] = Y.merge(state(mine), Y.emptyBase(), there(theirs)).state.sessions;
  assert.equal(s.updatedAt, at);
  assert.deepEqual(
    [s, ...s.versions].map(v => v.entries[0].sets[0][1]),
    [1, 2, 3, 4],
  );
  // The order of a record's keys is no difference.
  const turned = Object.fromEntries(Object.entries(sess('a', 1)).reverse());
  assert.deepEqual(Y.merge(state(sess('a', 1)), Y.emptyBase(), there(turned)).news, news());
});

test("a day with two versions isn't settled by another entry that fits one of them", async () => {
  const { phone, laptop } = await pair();
  phone.weigh(day('2026-12-04', 80));
  laptop.weigh(day('2026-12-04', 81));
  await phone.sync();
  await laptop.sync(); // 80 in front, 81 behind
  phone.weigh(day('2026-12-04', 80, 90));
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  inStep(phone, laptop);
  const b = phone.s.body.find(x => x.date === '2026-12-04');
  assert.deepEqual([b, ...b.versions].map(v => v.weight).sort(), [80, 80, 81]);
  // A weight that is only on this device.
  const other = await pair();
  other.phone.weigh(day('2026-12-06', null, 90));
  other.laptop.weigh(day('2026-12-06', 82));
  await other.phone.sync();
  await other.laptop.sync();
  const { weight, waist } = other.laptop.s.body.find(x => x.date === '2026-12-06');
  assert.deepEqual([weight, waist], [82, 90]);
});

test("trustTimes: a time from the future isn't trusted, and records that haven't changed keep theirs", async () => {
  const { phone, laptop, later } = await pair({ laptop: { off: 24 * 60 * MIN } });
  const was = phone.get('a').updatedAt;
  phone.edit(s => void s.plan.pop());
  await phone.sync();
  assert.ok(phone.s.edited.plan);
  laptop.put(sess('a', 10), sess('b', 1));
  const fixed = Y.trustTimes(laptop.s, laptop.memo.base, T + 61 * MIN, T + 61 * MIN);
  assert.deepEqual(
    fixed.sessions.map(s => s.updatedAt),
    [0, 0],
  );
  const wrong = Y.trustTimes(phone.s, phone.memo.base, T, T + 60 * MIN);
  assert.deepEqual([wrong.sessions[0].updatedAt, wrong.edited], [was, phone.s.edited]);
  later(1);
  const s = { ...phone.s, edited: { plan: T * 2, exercises: T, settings: T, versions: 0 }, plan: [] };
  assert.deepEqual(Y.trustTimes(s, phone.memo.base, T, T).edited, { ...s.edited, plan: 0 });
});

test('a changed exercise stays when the other device removed it, whichever syncs first', async () => {
  const { phone, laptop } = await pair();
  phone.edit(s => void (s.exercises['Romanian deadlift'].muscle = 'Other'));
  laptop.edit(s => void delete s.exercises['Romanian deadlift']);
  await laptop.sync();
  await phone.sync();
  await laptop.sync();
  inStep(phone, laptop);
  assert.deepEqual([phone.s.exercises['Romanian deadlift'].muscle, phone.s.versions], ['Other', {}]);
});

test('first sign-in: an exercise renamed on this device before is still there in the account', async () => {
  const { server, phone } = await pair(),
    tablet = device(server).edit(s => renameExercise(s, 'Plank', 'Front plank'));
  await tablet.sync();
  await phone.sync();
  inStep(phone, tablet);
  assert.ok(phone.s.exercises.Plank && phone.s.exercises['Front plank']);
});

test('disagreements about different settings wait together', async () => {
  const { phone, laptop, later } = await pair();
  for (const k of ['protein', 'bar']) {
    phone.edit(s => void (s.settings[k] = 11));
    laptop.edit(s => void (s.settings[k] = 12));
    await phone.sync();
    await laptop.sync();
    await phone.sync();
    later(60);
  }
  inStep(phone, laptop);
  assert.deepEqual(phone.s.versions, { settings: { protein: 12, bar: 12 } });
});

/* ---------- the round itself ---------- */

test('only what is new is downloaded, unless something is missing here', async () => {
  const { server, phone } = await pair();
  server.docs.set('sessions/bad', {
    kind: 'sessions',
    id: 'bad',
    v: VERSION,
    deleted: false,
    json: '{',
    time: 'z',
    n: 99,
  });
  await phone.sync();
  phone.remove('a');
  server.pulls.length = 0;
  await phone.sync();
  await phone.sync();
  assert.ok(!server.pulls.includes(null)); // neither a deletion nor an unreadable document makes it start over
  phone.edit(s => void (s.body = [])).edit(s => void (s.deleted.body = {})); // gone without a marker
  await phone.sync();
  assert.equal(server.pulls.at(-1), null);
});

test('sync waits for an open question, and merges what came of it', async () => {
  const { phone, laptop, later } = await pair();
  phone.put(sess('a', 9));
  await phone.sync();
  laptop.ready = async () => {
    laptop.ready = async () => {};
    laptop.put(sess('q', 1));
  };
  await laptop.sync();
  await phone.sync();
  inStep(phone, laptop);
  assert.deepEqual([phone.reps('q'), laptop.reps('a')], [1, 9]);
  // The same while a copy is being stored.
  phone.put(sess('a', 20));
  await phone.sync();
  laptop.put(sess('a', 30));
  later(20);
  phone.put(sess('a', 21));
  await phone.sync();
  laptop.keeping = () => laptop.put(sess('k', 1));
  await laptop.sync();
  await phone.sync();
  inStep(phone, laptop);
  assert.deepEqual([phone.reps('k'), phone.reps('a'), laptop.copies.length], [1, 21, 1]);
});

test('another device gets in between download and upload: nothing is overwritten', async () => {
  const { server, phone, laptop, later } = await pair();
  phone.put(sess('a', 9), sess('b', 1));
  later(10);
  laptop.put(sess('a', 10), sess('c', 1));
  server.meanwhile = () => laptop.sync();
  await phone.sync();
  await laptop.sync();
  inStep(phone, laptop);
  assert.deepEqual([phone.reps('a'), phone.s.sessions.length], [10, 3]);
  // An account where somebody always gets in between gives up instead of going round for ever.
  server.push = async () => null;
  phone.put(sess('z', 1));
  await assert.rejects(phone.sync(), e => e.code === 'busy' && e.message === 'busy');
});

test('something logged while syncing is kept and sent', async () => {
  const { server, phone, laptop } = await pair();
  phone.put(sess('b', 1));
  server.meanwhile = () => void phone.put(sess('c', 2)).remove('a');
  await phone.sync();
  await laptop.sync();
  inStep(phone, laptop);
  assert.deepEqual(phone.s.sessions.map(s => s.id).sort(), ['b', 'c']);
});

test('an account that was emptied is filled again from this device', async () => {
  const { server, phone, laptop } = await pair();
  server.docs.clear();
  assert.deepEqual(await phone.sync(), news());
  await laptop.sync();
  inStep(phone, laptop);
  assert.equal(server.docs.size, 3);
});

test('data from a newer version of the app stops the sync and changes nothing', async () => {
  const { server, phone } = await pair();
  server.docs.set('sessions/x', {
    kind: 'sessions',
    id: 'x',
    v: VERSION + 1,
    deleted: false,
    json: '{}',
    time: 'z',
    n: 99,
  });
  const before = structuredClone(phone.s);
  await assert.rejects(phone.sync(), e => e.code === 'newer');
  assert.deepEqual(phone.s, before);
  assert.equal(new Y.SyncError('other', 'why').message, 'other: why');
});

test('readDocs: older documents are upgraded, and the id comes from the document', () => {
  const doc = (kind, id, rec, v = VERSION) => ({ kind, id, v, deleted: false, json: JSON.stringify(rec), time: id });
  const r = Y.readDocs([
    doc('sessions', 'a', sess('other', 8), 5),
    doc('body', '2026-12-01', day('2020-01-01', '80'), 4),
    doc('profile', 'plan', { settings: { bar: 15 }, edited: { plan: 5 } }),
    { ...doc('sessions', 'gone', {}), deleted: true, json: '' },
  ]);
  assert.deepEqual(r.sessions.get('a'), { rec: sess('a', 8, { updatedAt: 0 }), deleted: false, time: 'a' });
  assert.deepEqual(r.body.get('2026-12-01').rec, { ...day('2026-12-01', 80), updatedAt: 0 });
  assert.deepEqual([r.profile.parts.settings.bar, r.profile.edited.plan, r.profile.time], [15, 5, 'plan']);
  assert.deepEqual(r.sessions.get('gone'), { rec: null, deleted: true, time: 'gone' });
});

test("a document that can't be read is left alone, or replaced by this device's own", async () => {
  const { server, phone, laptop } = await pair();
  for (const [id, json] of [
    ['bad', '{"id":'],
    ['worse', '{"date":"yesterday"}'],
  ])
    server.docs.set(`sessions/${id}`, { kind: 'sessions', id, v: VERSION, deleted: false, json, time: id, n: 99 });
  for (const d of [phone, laptop]) await d.sync();
  await phone.sync();
  assert.deepEqual([server.docs.get('sessions/bad').json, phone.s.sessions.length], ['{"id":', 1]);
  phone.put(sess('bad', 7));
  await phone.sync();
  await laptop.sync();
  inStep(phone, laptop);
  assert.equal(laptop.reps('bad'), 7);
  // A group where nothing makes sense.
  assert.equal(
    Y.readDocs([{ kind: 'profile', id: 'plan', v: 1, deleted: false, json: '{"sessions":5}', time: 'x' }]).profile,
    null,
  );
});

test('planDifferences: what only one plan has, workout by workout', () => {
  const item = (ex, sets = 3) => ({ ex, sets, min: 4, max: 6 }),
    plan = [
      { name: 'A', items: [item('Squat'), item('Bench')] },
      { name: 'B', items: [item('Row'), item('Dip')] },
      { name: 'C', items: [item('Curl')] },
    ],
    other = [
      { name: 'A', items: [item('Squat', 5), item('Bench')] },
      { name: 'B', items: [item('Dip'), item('Row')] },
      { name: 'D', items: [] },
    ];
  assert.deepEqual(Y.planDifferences(plan, plan), []);
  assert.deepEqual(Y.planDifferences(plan, other), [
    { name: 'A', here: ['Squat 3 × 4–6'], other: ['Squat 5 × 4–6'] },
    { name: 'B', here: [], other: [] },
    { name: 'C', here: ['Curl 3 × 4–6'], other: null },
    { name: 'D', here: null, other: [] },
  ]);
});
