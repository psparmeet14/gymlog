/* Pretend devices and an account for the sync tests. A device saves as src/store.js does; the account takes all changes or none, like the real one. */
import assert from 'node:assert/strict';
import * as Y from '../../src/core/sync.js';
import { fresh } from '../../src/core/defaults.js';

export const MIN = 60e3,
  T = Date.UTC(2026, 11, 20, 12);
export const sess = (id, reps, more = {}) => ({
  id,
  date: '2026-12-01',
  name: 'Upper body 1',
  entries: [{ ex: 'Back squat', sets: [[40, reps]] }],
  ...more,
});
export const day = (date, weight, waist = null, protein = false) => ({ date, weight, waist, protein });

/** The account: takes all changes or none, like the real one. */
export function account() {
  const docs = new Map();
  let n = 0;
  const key = d => `${d.kind}/${d.id}`;
  return {
    docs,
    clock: T,
    /** What each download started from. */
    pulls: [],
    /** Runs once, between a device's download and its upload. */
    meanwhile: null,
    async pull(since) {
      this.pulls.push(since);
      const got = [...docs.values()].filter(d => d.kind === 'profile' || since === null || d.n > +since);
      return { docs: got.map(d => ({ ...d })), next: String(n), time: this.clock };
    },
    async push(changes) {
      const first = this.meanwhile;
      this.meanwhile = null;
      if (first) await first();
      if (changes.some(c => (docs.get(key(c))?.time ?? null) !== c.time)) return null;
      return changes.map(({ hash, ...c }) => {
        docs.set(key(c), { ...c, n: ++n, time: `t${n}` });
        return `t${n}`;
      });
    },
  };
}
/** A phone or laptop: saves as src/store.js does, putting the time on what changed. */
export function device(server, { off = 0 } = {}) {
  let state = fresh(),
    known = Y.contents(state),
    memo = { base: Y.emptyBase(), since: null };
  const now = () => server.clock + off;
  const d = {
    copies: [],
    /** Runs while sync waits for the person, or stores a copy. */
    ready: async () => {},
    keeping: () => {},
    canKeep: true,
    get s() {
      return state;
    },
    get memo() {
      return memo;
    },
    /** Changes the data and saves it. */
    edit(change) {
      const next = structuredClone(state);
      const r = change(next) || next;
      const { dated, contents } = Y.stamp(known, r, now());
      state = { ...r, ...dated };
      known = contents;
      return d;
    },
    put: (...list) =>
      d.edit(s => void (s.sessions = s.sessions.filter(x => !list.some(l => l.id === x.id)).concat(list))),
    weigh: (...list) =>
      d.edit(s => void (s.body = s.body.filter(x => !list.some(l => l.date === x.date)).concat(list))),
    remove: id => d.edit(s => void (s.sessions = s.sessions.filter(x => x.id !== id))),
    /** What the browser does when it clears the log but not the rest, or everything. */
    lose(everything) {
      state = fresh();
      known = Y.contents(state);
      if (everything) memo = { base: Y.emptyBase(), since: null };
    },
    sync: () =>
      Y.syncRound(
        {
          state: () => state,
          memo: () => structuredClone(memo),
          now,
          ready: () => d.ready(),
          keep: async (copy, first) => {
            if (d.canKeep) d.copies.push({ copy: structuredClone(copy), first });
            d.keeping();
            return d.canKeep;
          },
          apply(s, m) {
            state = s;
            known = Y.contents(s);
            memo = structuredClone(m);
          },
        },
        server,
      ),
    get: id => state.sessions.find(s => s.id === id),
    reps: id => d.get(id)?.entries[0].sets[0][1],
  };
  return d;
}
/** Two devices that agree on session a (8 reps), 1 Dec's weight and everything else. */
export async function pair(more = {}) {
  const server = account(),
    phone = device(server, more.phone),
    laptop = device(server, more.laptop);
  phone.put(sess('a', 8)).weigh(day('2026-12-01', 80));
  await phone.sync();
  await laptop.sync();
  server.clock += 60 * MIN;
  const later = m => (server.clock += m * MIN);
  return { server, phone, laptop, later };
}
export const inStep = (...all) => {
  const view = d => {
    const { draft, deleted, edited, ...s } = structuredClone(d.s);
    s.sessions.sort((a, b) => (a.id < b.id ? -1 : 1));
    s.body.sort((a, b) => (a.date < b.date ? -1 : 1));
    for (const r of [...s.sessions, ...s.body]) delete r.updatedAt;
    return s;
  };
  for (const d of all.slice(1)) assert.deepEqual(view(d), view(all[0]));
  for (const d of all) assert.deepEqual(Y.changes(d.s, d.memo.base), []);
};
