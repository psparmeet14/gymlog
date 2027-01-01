// @ts-check
/* Automatic backup and sync: what changed on this device, and how this device's copy and the account's become one.
   The rules are the table in Phase 7 of docs/ROADMAP.md. No network here: syncRound() is given the device and the server to work with.
   Three ideas carry it:
   - `Base` remembers what this device and the account last agreed on, so "changed here" and "changed there" are facts and need no clock.
   - Edit times only settle which of two changes is newer. When they can't be trusted or are too close, both versions are kept.
   - Missing never means deleted. Only a delete marker deletes, and only a record nobody has changed meanwhile. */
import { VERSION, migrate, normalize } from './data.js';
import { fresh } from './defaults.js';
/** @import { State, Session, BodyEntry, Part, PartVersions } from './data.js' */

/**
 * @typedef {'sessions'|'body'} Kind
 * @typedef {{ kind: Kind|'profile', id: string, v: number, deleted: boolean, json: string, time: string }} Doc
 *   One document in the account: a session, a body entry, or the profile (plan, exercises, settings, other versions of those). `time`: the server's mark for this state of it.
 * @typedef {{ kind: Kind|'profile', id: string, v: number, deleted: boolean, json: string, time: string|null, hash: string }} Change
 *   A document to send. `time`: the state it replaces (null: there is none), so that a change made there meanwhile is never overwritten.
 * @typedef {Record<string, [hash: string, time: string]>} Seen  By id: the content both sides last agreed on, or GONE.
 * @typedef {{ time: string, parts: Parts }} SeenProfile
 * @typedef {{ sessions: Seen, body: Seen, profile: SeenProfile|null }} Base
 * @typedef {Pick<State, Part>} Parts
 * @typedef {{ rec: any, deleted: boolean, time: string }} Record_  `rec` is null when deleted, or when it can't be read.
 * @typedef {{ sessions: Map<string, Record_>, body: Map<string, Record_>, profile: { time: string, parts: Parts, edited: State['edited'] }|null }} There
 * @typedef {{ added: number, changed: number, removed: number, kept: number, two: number, parts: boolean }} News
 *   What a sync did to this device's copy. `kept`: deleted on one side but changed on the other. `two`: now has two versions. `parts`: the plan, exercises or settings changed.
 */

const GONE = '', // in Base: deleted there
  UNREADABLE = '?';
/** @type {Kind[]} */
const KINDS = ['sessions', 'body'];
/** @type {Part[]} */
const PARTS = ['plan', 'exercises', 'settings', 'versions'];
const MINUTE = 60e3;
/** Edits closer together than this can't be told apart. Clocks further off than CLOCK aren't trusted, so two trusted ones never get the order wrong. */
const CLOSE = 5 * MINUTE,
  CLOCK = 2 * MINUTE;
const BATCH = 200; // documents sent at a time
const MANY = 5; // this many records removed at once: keep a copy first

/** @returns {Base} */
export const emptyBase = () => ({ sessions: {}, body: {}, profile: null });
/** @returns {News} */
const noNews = () => ({ added: 0, changed: 0, removed: 0, kept: 0, two: 0, parts: false });
/** @param {Kind} kind @param {any} rec @returns {string} */
const idOf = (kind, rec) => (kind === 'sessions' ? rec.id : rec.date);
const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);

/* ---------- what changed on this device since it was last saved ---------- */

/** A record without its edit time, as text. */
const text = rec => JSON.stringify({ ...rec, updatedAt: undefined });
/** What the data looks like now, to compare with after the next change. @param {State} state */
export const contents = state => ({
  sessions: new Map(state.sessions.map(s => [s.id, text(s)])),
  body: new Map(state.body.map(b => [b.date, text(b)])),
  parts: /** @type {Record<Part, string>} */ (Object.fromEntries(PARTS.map(p => [p, JSON.stringify(state[p])]))),
});
/**
 * Puts the time on everything that changed since `before`, and a delete marker for every record that is gone.
 * @param {ReturnType<typeof contents>} before @param {State} state @param {number} at  now, in ms
 * @returns {{ dated: Pick<State, 'sessions'|'body'|'deleted'|'edited'>, contents: ReturnType<typeof contents>, changed: boolean }}
 */
export function stamp(before, state, at) {
  const now = contents(state);
  let changed = false;
  const date = (/** @type {Kind} */ kind) => {
    const markers = { ...state.deleted[kind] };
    for (const id of before[kind].keys())
      if (!now[kind].has(id)) {
        if (!(id in markers)) markers[id] = at;
        changed = true;
      }
    const list = /** @type {any[]} */ (state[kind]).map(rec => {
      const id = idOf(kind, rec);
      delete markers[id];
      if (before[kind].get(id) === now[kind].get(id)) return rec;
      changed = true;
      return { ...rec, updatedAt: at };
    });
    return { list, markers };
  };
  const sessions = date('sessions'),
    body = date('body'),
    edited = { ...state.edited };
  for (const p of PARTS)
    if (before.parts[p] !== now.parts[p]) {
      edited[p] = at;
      changed = true;
    }
  return {
    dated: {
      sessions: sessions.list,
      body: body.list,
      deleted: { sessions: sessions.markers, body: body.markers },
      edited,
    },
    contents: now,
    changed,
  };
}

/* ---------- comparing ---------- */

/** Text that is the same for the same data, whatever the order of its keys. */
const canonical = x =>
  JSON.stringify(x, (_, v) =>
    isObj(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map(k => [k, v[k]]),
        )
      : v,
  );
/** A short fingerprint of a text: 53 bits (cyrb53). @param {string} s */
function fingerprint(s) {
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/** What a record says, without when it was last changed. @param {any} rec */
const hash = rec => fingerprint(canonical({ ...rec, updatedAt: undefined }));
/** @param {any} a @param {any} b */
const same = (a, b) => canonical(a) === canonical(b);
/** Which edit is newer: 1 for `a`, -1 for `b`, or 0 when it can't be told. @param {number} a @param {number} b */
const newer = (a, b) => (!a || !b || Math.abs(a - b) < CLOSE ? 0 : Math.sign(a - b));

/* ---------- reading the account's documents ---------- */

/** @param {State} s @returns {Parts} */
const partsOf = s => ({ plan: s.plan, exercises: s.exercises, settings: s.settings, versions: s.versions });
/**
 * Documents from the account as clean records of the current version. Each group of documents saved by the same version is upgraded and checked like a backup file.
 * @param {Doc[]} docs @returns {There | null}  null when a newer version of Gymlog saved one of them
 */
export function readDocs(docs) {
  /** @type {There} */
  const out = { sessions: new Map(), body: new Map(), profile: null },
    byVersion = new Map();
  for (const d of docs) {
    if (d.v > VERSION) return null;
    if (d.kind !== 'profile') out[d.kind].set(d.id, { rec: null, deleted: d.deleted, time: d.time });
    if (d.deleted) continue;
    const g = byVersion.get(d.v) || { v: d.v, sessions: [], body: [] };
    byVersion.set(d.v, g);
    try {
      const rec = JSON.parse(d.json);
      if (d.kind === 'profile') Object.assign(g, { ...rec, time: d.time });
      else g[d.kind].push(d.kind === 'sessions' ? { ...rec, id: d.id } : { ...rec, date: d.id });
    } catch (e) {
      /* stays unreadable */
    }
  }
  for (const { time, ...g } of byVersion.values()) {
    const r = normalize(migrate(g), fresh());
    if (!r.ok) continue;
    for (const kind of KINDS)
      for (const rec of r.state[kind]) {
        const d = out[kind].get(idOf(kind, rec));
        if (d) d.rec = rec;
      }
    if (time) out.profile = { time, parts: partsOf(r.state), edited: r.state.edited };
  }
  return out;
}

/* ---------- merging ---------- */

/** A record without its other versions. @template {Session|BodyEntry} T @param {T} rec @returns {T} */
function alone(rec) {
  const { versions, ...rest } = rec;
  void versions;
  return /** @type {T} */ (rest);
}
/** Both versions of a record: the account's in front, the others behind it, once each. @template {Session|BodyEntry} T @param {T} theirs @param {T} mine @returns {T} */
function both(theirs, mine) {
  const seen = new Set([hash(alone(theirs))]),
    versions = [alone(mine), ...(theirs.versions || []), ...(mine.versions || [])].filter(
      x => !seen.has(hash(x)) && seen.add(hash(x)),
    );
  const updatedAt = Math.max(theirs.updatedAt, mine.updatedAt);
  return /** @type {T} */ ({ ...alone(theirs), updatedAt, versions });
}
/** A day's weight from one device and its waist from another belong together. Null when they disagree. @param {BodyEntry} a @param {BodyEntry} b @returns {BodyEntry|null} */
function sameDay(a, b) {
  const clash = k => a[k] !== null && b[k] !== null && a[k] !== b[k];
  if (clash('weight') || clash('waist') || a.versions || b.versions) return null;
  return {
    ...a,
    weight: a.weight ?? b.weight,
    waist: a.waist ?? b.waist,
    protein: a.protein || b.protein,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}

/**
 * Forgets edit times that can't be right: those of changes made here while this device's clock is wrong, and ones from the future.
 * @param {State} state @param {Base} base @param {number} server  the server's time, in ms @param {number} device  this device's time at that moment @returns {State}
 */
export function trustTimes(state, base, server, device) {
  const wrong = Math.abs(server - device) > CLOCK,
    sure = at => !wrong && at <= server + CLOCK;
  const check = (/** @type {Kind} */ kind) =>
    /** @type {any[]} */ (state[kind]).map(rec => {
      const was = base[kind][idOf(kind, rec)];
      return sure(rec.updatedAt) || (was && was[0] === hash(rec)) ? rec : { ...rec, updatedAt: 0 };
    });
  const edited = { ...state.edited };
  for (const p of PARTS)
    if (!sure(edited[p]) && !(base.profile && same(base.profile.parts[p], state[p]))) edited[p] = 0;
  return { ...state, sessions: check('sessions'), body: check('body'), edited };
}

/**
 * Merges the account's documents into this device's data. What changed only here stays as it is and is sent afterwards (see changes()).
 * @param {State} state @param {Base} base @param {There} there
 * @returns {{ state: State, base: Base, news: News, copy: State|null }} `copy`: a state to keep under Earlier versions first, holding everything this replaces on either side
 */
export function merge(state, base, there) {
  const news = noNews(),
    first = !base.profile,
    /** @type {State} */
    out = { ...state, deleted: { ...state.deleted } },
    /** @type {Base} */
    next = { ...base },
    /** The state before, with the account's replaced versions put in. @type {State} */
    copy = { ...state };
  let keep = false;

  for (const kind of KINDS) {
    const mine = new Map(/** @type {any[]} */ (state[kind]).map(rec => [idOf(kind, rec), rec])),
      old = new Map(mine),
      gone = { ...state.deleted[kind] },
      seen = (next[kind] = { ...base[kind] });
    for (const [id, { rec, deleted, time }] of there[kind]) {
      const l = mine.get(id),
        before = id in seen ? seen[id][0] : undefined,
        here = l ? hash(l) : id in gone ? GONE : undefined;
      if (!rec && !deleted) {
        seen[id] = [UNREADABLE, time]; // replaced if this device has the record, else left alone
        continue;
      }
      const now = deleted ? GONE : hash(rec);
      seen[id] = [now, time];
      if (here === undefined) {
        // New here, or missing without having been deleted.
        if (deleted) continue;
        mine.set(id, rec);
        news.added++;
      } else if (here === now || now === before) {
        continue; // the same, or changed only here
      } else if (here === before) {
        // Changed only there.
        if (deleted) {
          mine.delete(id);
          news.removed++;
        } else {
          mine.set(id, rec);
          news.changed++;
        }
      } else if (here === GONE) {
        mine.set(id, rec); // deleted here, changed there: the change stays
        if (!first) news.kept++;
      } else if (deleted) {
        if (!first) news.kept++; // changed here, deleted there: the change stays and is sent again
      } else {
        // Changed on both sides, or never compared before.
        const day = kind === 'body' ? sameDay(rec, l) : null,
          order = newer(rec.updatedAt, l.updatedAt);
        if (day) mine.set(id, day);
        else if (order > 0) {
          mine.set(id, rec);
          news.changed++;
          keep = true;
        } else if (order < 0) {
          old.set(id, rec);
          keep = true;
        } else {
          mine.set(id, both(rec, l));
          news.two++;
        }
      }
    }
    // Markers have done their work once the account has them; ones for records it never had aren't needed.
    for (const id of Object.keys(gone)) if (mine.has(id) || !seen[id] || seen[id][0] === GONE) delete gone[id];
    out.deleted[kind] = gone;
    /** @type {any} */ (out)[kind] = [...mine.values()];
    /** @type {any} */ (copy)[kind] = [...old.values()];
  }

  if (there.profile) {
    const p = mergeParts(state, base.profile, there.profile);
    Object.assign(out, p.parts, { edited: p.edited });
    next.profile = { time: there.profile.time, parts: there.profile.parts };
    news.parts = PARTS.some(k => !same(state[k], out[k]));
    Object.assign(copy, p.replaced);
    if (p.replaced) keep = true;
  }
  // An exercise a workout still uses keeps its definition, whichever side it comes from.
  const known = { ...(there.profile && there.profile.parts.exercises), ...state.exercises },
    lost = new Set(
      [...out.plan.flatMap(w => w.items), ...out.sessions.flatMap(s => s.entries)]
        .map(x => x.ex)
        .filter(ex => !Object.hasOwn(out.exercises, ex) && Object.hasOwn(known, ex)),
    );
  if (lost.size) out.exercises = { ...out.exercises, ...Object.fromEntries([...lost].map(ex => [ex, known[ex]])) };

  const joining = first && (there.profile || there.sessions.size || there.body.size);
  if (news.removed >= MANY || (joining && (state.sessions.length || state.body.length))) keep = true;
  return { state: out, base: next, news, copy: keep ? copy : null };
}

/**
 * Merges the plan, exercises and settings. Settings and exercises are compared one by one, the plan as a whole.
 * On a first sign-in the defaults stand in for what was last agreed on, so a plan nobody has touched gives way to one that somebody made.
 * @param {State} state @param {SeenProfile|null} seen @param {NonNullable<There['profile']>} there
 * @returns {{ parts: Parts, edited: State['edited'], replaced: Partial<Parts>|null }} `replaced`: the account's older versions that gave way
 */
function mergeParts(state, seen, there) {
  const mine = partsOf(state),
    theirs = there.parts,
    start = fresh();
  /** @type {PartVersions} */
  const other = {};
  /** @type {Partial<Parts>} */
  const replaced = {};
  /** One value of a part. `tie` says what to do with mine when it can't be told which is newer. @param {Part} part */
  const pick = (part, l, r, was, tie, older) => {
    if (same(l, r) || same(l, was)) return r;
    if (same(r, was)) return l;
    if (l === undefined || r === undefined) return l ?? r; // removed on one side, changed on the other
    const order = seen ? newer(there.edited[part], state.edited[part]) : 0;
    if (order > 0) older();
    else if (order < 0) older(r);
    else tie(l);
    return order < 0 ? l : r;
  };
  /** Every key of two objects, merged by `pick`. */
  const each = (part, was, tie) => {
    const out = {},
      l = mine[part],
      r = theirs[part];
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const v = pick(
        part,
        l[k],
        r[k],
        was(k),
        x => tie(k, x),
        old => {
          if (!replaced[part]) /** @type {any} */ (replaced)[part] = { ...l };
          if (old !== undefined) replaced[part][k] = old;
        },
      );
      if (v !== undefined) out[k] = v;
    }
    return out;
  };
  const was = seen && seen.parts;
  const plan = pick(
    'plan',
    mine.plan,
    theirs.plan,
    was ? was.plan : start.plan,
    l => (other.plan = l),
    (old = mine.plan) => (replaced.plan = old),
  );
  const exercises = each(
    'exercises',
    k => (was ? was.exercises[k] : k in mine.exercises && k in theirs.exercises ? start.exercises[k] : undefined),
    (k, l) => ((other.exercises ||= {})[k] = l),
  );
  const settings = each(
    'settings',
    k => (was || start).settings[k],
    (k, l) => ((other.settings ||= {})[k] = l),
  );
  const versions = each(
      'versions',
      k => (was ? was.versions[k] : undefined),
      () => (replaced.versions ||= { ...mine.versions }),
    ),
    waiting = { ...versions };
  if (other.plan) versions.plan = other.plan;
  for (const k of ['exercises', 'settings']) if (other[k]) versions[k] = { ...versions[k], ...other[k] };
  if (Object.keys(waiting).some(k => !same(waiting[k], versions[k]))) replaced.versions ||= waiting;
  const parts = /** @type {Parts} */ ({ plan, exercises, settings, versions }),
    edited = { ...state.edited };
  for (const p of PARTS) {
    if (same(parts[p], theirs[p])) edited[p] = there.edited[p];
    else if (!same(parts[p], mine[p])) edited[p] = Math.max(edited[p], there.edited[p]);
  }
  return { parts, edited, replaced: Object.keys(replaced).length ? replaced : null };
}

/* ---------- sending ---------- */

/** What the account doesn't have yet: the profile first, then records, then deletions. @param {State} state @param {Base} base @returns {Change[]} */
export function changes(state, base) {
  /** @type {Change[]} */
  const out = [],
    parts = partsOf(state);
  if (!base.profile || !same(base.profile.parts, parts))
    out.push({
      kind: 'profile',
      id: 'plan',
      v: VERSION,
      deleted: false,
      json: JSON.stringify({ ...parts, edited: state.edited }),
      time: base.profile && base.profile.time,
      hash: '',
    });
  for (const kind of KINDS) {
    for (const rec of state[kind]) {
      const id = idOf(kind, rec),
        h = hash(rec),
        was = base[kind][id];
      if (!was || was[0] !== h)
        out.push({
          kind,
          id,
          v: VERSION,
          deleted: false,
          json: JSON.stringify(rec),
          time: was ? was[1] : null,
          hash: h,
        });
    }
    for (const id of Object.keys(state.deleted[kind])) {
      const was = base[kind][id];
      if (was && was[0] !== GONE) out.push({ kind, id, v: VERSION, deleted: true, json: '', time: was[1], hash: GONE });
    }
  }
  return out;
}
/** The base once the account has taken these changes, each with the server's mark for it. @param {Base} base @param {Change[]} sent @param {string[]} times @returns {Base} */
function settled(base, sent, times) {
  const out = { ...base, sessions: { ...base.sessions }, body: { ...base.body } };
  sent.forEach((c, i) => {
    if (c.kind === 'profile') out.profile = { time: times[i], parts: partsOf(JSON.parse(c.json)) };
    else out[c.kind][c.id] = [c.hash, times[i]];
  });
  return out;
}
/** Delete markers the account now has, or never needed, are dropped. @param {State} state @param {Base} base @returns {State['deleted']} */
const markersLeft = (state, base) => {
  const left = (/** @type {Kind} */ kind) =>
    Object.fromEntries(
      Object.entries(state.deleted[kind]).filter(([id]) => base[kind][id] && base[kind][id][0] !== GONE),
    );
  return { sessions: left('sessions'), body: left('body') };
};

/** Records both sides had that are gone from this device without a delete marker, as when the browser lost its data. @param {State} state @param {Base} base */
function isIncomplete(state, base) {
  return KINDS.some(kind => {
    const have = new Set(/** @type {any[]} */ (state[kind]).map(rec => idOf(kind, rec)));
    return Object.entries(base[kind]).some(
      ([id, [h]]) => h !== GONE && h !== UNREADABLE && !have.has(id) && !(id in state.deleted[kind]),
    );
  });
}

/* ---------- a round of sync ---------- */

/** A sync that couldn't finish. `code` says why; src/ui/sync.js has the words for each. */
export class SyncError extends Error {
  /** @param {string} code @param {string} [detail] */
  constructor(code, detail = '') {
    super(`${code}${detail && `: ${detail}`}`);
    this.code = code;
  }
}
/**
 * @typedef {{ base: Base, since: string|null }} Memo  What this device remembers between rounds. `since`: where the last download ended (null: download everything).
 * @typedef {{
 *   state: () => State, memo: () => Memo, now: () => number, ready: () => Promise<any>,
 *   keep: (copy: State, first: boolean) => Promise<boolean>,
 *   apply: (state: State, memo: Memo, news?: News) => void,
 * }} Device  `apply` saves both or throws; with `news` it follows a merge. `keep` stores a copy under Earlier versions; false when it can't. `ready` waits while the person is answering a question about the data.
 * @typedef {{ pull: (since: string|null) => Promise<{ docs: Doc[], next: string, time: number }>, push: (changes: Change[]) => Promise<string[]|null> }} Server
 *   `pull` always brings the profile, if there is one, and `time`, the server's clock. `push` takes all changes or none: null when one of them was changed there meanwhile.
 */
/**
 * Brings this device and the account together: download, merge, upload. Starts over when another device got in between.
 * @param {Device} device @param {Server} server @returns {Promise<News>}
 */
export async function syncRound(device, server) {
  const total = noNews();
  for (let round = 0; round < 8; round++) {
    let { base, since } = device.memo();
    // This device lost data: join again as if for the first time, so the defaults it started from don't pass for changes.
    if (isIncomplete(device.state(), base)) [base, since] = [emptyBase(), null];
    const got = await server.pull(since),
      here = device.now(),
      there = readDocs(got.docs);
    if (!there) throw new SyncError('newer');
    if (!there.profile && base.profile) {
      // The account was emptied. Missing isn't deleted: start again from what this device has.
      device.apply(device.state(), { base: emptyBase(), since: null });
      continue;
    }
    const join = async (/** @type {number} */ clock) => {
      await device.ready();
      return merge(trustTimes(device.state(), base, got.time, clock), base, there);
    };
    let m = await join(here);
    if (m.copy) {
      // Where no copy can be kept, no edit gives way to a newer one: without times, both versions stay.
      const kept = await device.keep(m.copy, !base.profile);
      m = await join(kept ? here : 0); // the person may have changed something meanwhile, too
    }
    device.apply(m.state, { base: m.base, since: got.next }, m.news);
    for (const k of /** @type {const} */ (['added', 'changed', 'removed', 'kept', 'two'])) total[k] += m.news[k];
    total.parts ||= m.news.parts;

    let taken = true;
    while (taken) {
      const memo = device.memo(),
        send = changes(device.state(), memo.base).slice(0, BATCH);
      if (!send.length) return total;
      const times = await server.push(send);
      if (!times) taken = false;
      else {
        const next = settled(memo.base, send, times),
          state = device.state();
        device.apply({ ...state, deleted: markersLeft(state, next) }, { ...memo, base: next });
      }
    }
  }
  throw new SyncError('busy');
}

/* ---------- picking one of two versions ---------- */

/**
 * Keeps one version of a record. @template {Session|BodyEntry} T
 * @param {T} rec @param {number} i  which of `versions`, or -1 for the one in front @returns {T}
 */
export const chooseVersion = (rec, i) => alone(/** @type {T} */ (i < 0 ? rec : rec.versions[i]));
/** Uses the other device's plan, exercises and settings where they differ (`other`), or keeps what is used now. @param {State} state @param {boolean} other @returns {State} */
export function chooseParts(state, other) {
  const { plan, exercises, settings } = state.versions;
  return {
    ...state,
    versions: {},
    ...(other && {
      plan: plan || state.plan,
      exercises: { ...state.exercises, ...exercises },
      settings: { ...state.settings, ...settings },
    }),
  };
}
/**
 * What differs between two plans, workout by workout: the exercises only one of them has, or has with other sets.
 * @param {State['plan']} here @param {State['plan']} other
 * @returns {{ name: string, here: string[]|null, other: string[]|null }[]}  null: this plan doesn't have that workout. Two empty lists: the same exercises in another order.
 */
export function planDifferences(here, other) {
  const lines = w => w && w.items.map(it => `${it.ex} ${it.sets} × ${it.min}–${it.max}`),
    out = [];
  for (const name of new Set([...here, ...other].map(w => w.name))) {
    const [a, b] = [here, other].map(plan => plan.find(w => w.name === name));
    if (same(a, b)) continue;
    const [l, r] = [lines(a) || null, lines(b) || null];
    out.push(
      l && r
        ? { name, here: l.filter(x => !r.includes(x)), other: r.filter(x => !l.includes(x)) }
        : { name, here: l, other: r },
    );
  }
  return out;
}
