/* Automatic backup and sync: random histories on three devices. More of them: SEEDS=1000-3000 node --test tests/unit/sync-random.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from '../../src/core/sync.js';
import { TEMPLATES } from '../../src/core/templates.js';
import { MIN, sess, day, account, device, inStep } from './devices.mjs';

const [FROM, TO] = (process.env.SEEDS || '1-200').split('-').map(Number),
  COUNT = TO - FROM + 1;
/** A repeatable random number generator (mulberry32). */
const random = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/**
 * Three devices log, edit, delete, pick versions, lose their data and sync in any order, sometimes in the middle of each other's.
 * Every session's reps are a number used once, so it can be checked that nothing anyone wrote is lost:
 * it must still be somewhere (in front, as another version or in a kept copy), unless someone who had seen it replaced or deleted it.
 */
async function history(seed) {
  const rnd = random(seed),
    int = n => Math.floor(rnd() * n),
    server = account(),
    all = [0, 0, rnd() < 0.3 ? (int(200) - 100) * MIN : 0].map(off => device(server, { off }));
  const written = new Set(),
    replaced = new Set();
  let n = 100;
  const marks = s => [s, ...(s.versions || [])].map(v => v.entries[0].sets[0][1]);
  for (let step = 0; step < 40; step++) {
    const d = all[int(3)],
      s = d.s.sessions.length ? d.s.sessions[int(d.s.sessions.length)] : null,
      what = rnd();
    server.clock += int(12) * MIN;
    if (what < 0.25 || !s) {
      written.add(++n);
      d.put(sess(`s${seed}-${n}`, n));
    } else if (what < 0.45) {
      if (s.versions) {
        const i = int(s.versions.length + 1) - 1,
          stays = Y.chooseVersion(s, i);
        for (const m of marks(s)) if (m !== marks(stays)[0]) replaced.add(m);
        d.edit(st => void (st.sessions = st.sessions.map(x => (x.id === s.id ? stays : x))));
      } else {
        replaced.add(marks(s)[0]);
        written.add(++n);
        d.put(sess(s.id, n));
      }
    } else if (what < 0.53) {
      for (const m of marks(s)) replaced.add(m);
      d.remove(s.id);
    } else if (what < 0.6)
      d.weigh(day(`2026-12-0${1 + int(4)}`, rnd() < 0.5 ? 70 + int(9) : null, rnd() < 0.5 ? 80 : null));
    else if (what < 0.66) d.edit(st => void (st.settings.protein = 100 + int(90)));
    else if (what < 0.7) d.edit(st => void (st.plan = structuredClone(TEMPLATES[int(2)].plan)));
    else if (what < 0.72 && Object.keys(d.s.versions).length) d.edit(st => Y.chooseParts(st, rnd() < 0.5));
    else if (what < 0.74 && !Y.changes(d.s, d.memo.base).length) {
      await d.sync(); // what was backed up comes back, all of it
      const plan = JSON.stringify(d.s.plan);
      d.lose(rnd() < 0.5);
      await d.sync();
      assert.equal(JSON.stringify(d.s.plan), plan, `seed ${seed}: the plan was lost`);
    } else {
      if (rnd() < 0.3) server.meanwhile = () => all[(all.indexOf(d) + 1) % 3].sync();
      await d.sync();
    }
  }
  for (let i = 0; i < 3; i++) for (const d of all) await d.sync();
  inStep(...all);
  const places = [...all.map(d => d.s), ...all.flatMap(d => d.copies.map(c => c.copy))],
    found = new Set(places.flatMap(s => s.sessions.flatMap(marks)));
  for (const m of written) assert.ok(found.has(m) || replaced.has(m), `seed ${seed}: ${m} was lost`);
  // In front or as a version everywhere, unless it was replaced, or lost to a newer edit and kept in a copy.
  return all[0].s.sessions.some(s => s.versions);
}
test('random histories on three devices end the same everywhere, and nothing anyone wrote is lost', async () => {
  let two = 0;
  for (let seed = FROM; seed < FROM + COUNT; seed++) if (await history(seed)) two++;
  assert.ok(two > COUNT / 75, `only ${two} ended with two versions`); // the hard case does come up
});
