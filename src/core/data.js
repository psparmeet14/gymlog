// @ts-check
/* Gymlog data rules: validation and migration of saved data. Pure functions: no page, no storage, no clock.
   Used by startup, backup restore, snapshot restore and history import, so every way data enters the app is checked the same way. */

/**
 * The saved data. Everything is stored under one localStorage key; see CLAUDE.md for the rules.
 * @typedef {'barbell'|'kg'|'plates'|'bw'|'time'} ExerciseType  How an exercise is logged.
 * @typedef {{ muscle: string, type: ExerciseType, inc?: number, also?: string[] }} Exercise  `inc` replaces the usual weight step. `also`: helper muscles, counted as half a set.
 * @typedef {[number, number, ...any[]]} LoggedSet  [weight, reps]. Barbell: kg per side. Timed: reps holds seconds. Bodyweight: added kg.
 * @typedef {{ ex: string, sets: LoggedSet[], raw?: string, est?: boolean }} Entry  One exercise in a session. `raw`: the text it was imported from.
 * @typedef {{ id: string, date: string, name: string, entries: Entry[], approx?: boolean, easy?: boolean, updatedAt?: number, versions?: Session[] }} Session  `date` is a local 'YYYY-MM-DD'. `easy`: an easier workout, which targets, trends and stall checks ignore.
 * @typedef {{ ex: string, sets: number, min: number, max: number }} PlanItem  One exercise of a workout: sets and the rep range.
 * @typedef {{ name: string, items: PlanItem[] }} Workout
 * @typedef {{ date: string, weight: number|null, waist: number|null, protein: boolean, updatedAt?: number, versions?: BodyEntry[] }} BodyEntry
 *   On sessions and body entries, `updatedAt` is when it was last changed, in ms (0: not known; store.js fills it in when saving). `versions`: what other devices
 *   made of the same record when sync couldn't tell which is newer. Nothing is counted from them, and they go when the person picks one.
 * @typedef {'all'|'first'} AddWeight  When the weight goes up: every set, or the first set, reached the top of the range.
 * @typedef {'lose'|'maintain'|'gain'} Goal
 * @typedef {'male'|'female'} Sex
 * @typedef {'sit'|'feet'|'physical'} Daily  Daily life outside training: mostly sitting, on your feet, physical work.
 * @typedef {{ bar: number, target: number, protein: number, key: string[], addWeight: AddWeight, sound: boolean, awake: boolean, goal: Goal|null, sex: Sex|null, age: number|null, height: number|null, daily: Daily }} Settings
 *   Bar weight, sessions a week, protein grams, key lifts, progression, sound and vibration when a rest ends, screen kept on during a workout. The rest are answers to the calculator, null until given; height is in cm.
 * @typedef {{ w: number|null, r: number|null, done: boolean }} DraftSet
 * @typedef {{ ex: string, min: number, max: number, note: string, sets: DraftSet[], full?: DraftSet[] }} DraftItem  `full`: the normal sets, while the workout is an easier one.
 * @typedef {{ from: number, secs: number }} Rest  A rest between sets: when it began, in ms, and how long it is.
 * @typedef {{ made: string, date: string, name: string, items: DraftItem[], editId?: string, dateSet?: boolean, easy?: boolean, started?: number, rest?: Rest }} Draft  The workout in progress. `started`: when the first set was ticked, in ms.
 * @typedef {{ v: number, settings: Settings, exercises: Record<string, Exercise>, plan: Workout[], sessions: Session[], body: BodyEntry[], draft: Draft|null, deleted: Deleted, edited: Record<Part, number>, versions: PartVersions }} State
 * @typedef {{ sessions: Record<string, number>, body: Record<string, number> }} Deleted  Delete markers for sync: a session's id or a body entry's date, and when, in ms.
 * @typedef {'plan'|'exercises'|'settings'|'versions'} Part  What syncs besides records. `edited` says when each was last changed, in ms (0: not known).
 * @typedef {{ plan?: Workout[], exercises?: Record<string, Exercise>, settings?: Partial<Settings> }} PartVersions  Another device's plan, exercises and settings, where they differ, until the person picks.
 * @typedef {Record<string, number>} Dropped  Records left out, counted by kind ('sessions', 'sets', …).
 */

const VERSION = 6; // version of the saved data this code writes
const MUSCLES = [
  'Chest',
  'Back',
  'Shoulders',
  'Quads',
  'Hamstrings & glutes',
  'Biceps',
  'Triceps',
  'Calves',
  'Abs',
  'Other',
];
const ADD_WEIGHT = ['all', 'first'];
const GOALS = ['lose', 'maintain', 'gain'],
  SEXES = ['male', 'female'],
  DAILY = ['sit', 'feet', 'physical'];
/** Answers outside these are slips, like a height in metres. @type {Record<'age'|'height', [number, number]>} */
const SENSIBLE = { age: [1, 120], height: [100, 250] };
const TYPES = ['barbell', 'kg', 'plates', 'bw', 'time'];

/* Each entry upgrades data from version n to n + 1. A step never changes once it has shipped. */
const MIGRATIONS = {
  // Version 2 added helper muscles (`also`). The exercises the app comes with get theirs; the person's own start with none.
  1: s => {
    const presses = ['Barbell bench press', 'Incline DB press', 'DB bench press', 'Seated DB press'],
      pulls = ['Seated machine row', 'Pull-ups', 'One-arm DB row'],
      squats = ['Back squat', 'Bulgarian split squat', 'Leg press'];
    const helper = name =>
      presses.includes(name)
        ? 'Triceps'
        : pulls.includes(name)
          ? 'Biceps'
          : squats.includes(name)
            ? 'Hamstrings & glutes'
            : name === 'Deadlift'
              ? 'Back'
              : null;
    if (!isObj(s.exercises)) return { ...s, v: 2 };
    const exercises = {};
    for (const [name, e] of Object.entries(s.exercises)) {
      const m = helper(name);
      exercises[name] = m && isObj(e) && e.muscle !== m && !('also' in e) ? { ...e, also: [m] } : e;
    }
    return { ...s, v: 2, exercises };
  },
  // Version 3 added the progression setting, the mark on easier sessions and Romanian deadlift. The plan stays as it is.
  2: s => {
    const out = { ...s, v: 3 },
      name = 'Romanian deadlift';
    if (isObj(s.settings)) out.settings = { ...s.settings, addWeight: 'all' };
    if (isObj(s.exercises) && !Object.keys(s.exercises).some(n => n.toLowerCase() === name.toLowerCase()))
      out.exercises = { ...s.exercises, [name]: { muscle: 'Hamstrings & glutes', type: 'barbell', also: ['Back'] } };
    return out;
  },
  // Version 4 added the sound and screen settings, and the times a workout in progress keeps.
  3: s => ({ ...s, v: 4, ...(isObj(s.settings) && { settings: { ...s.settings, sound: true, awake: true } }) }),
  // Version 5 added the goal and the calculator's answers. None are assumed, apart from a day of mostly sitting.
  4: s => ({
    ...s,
    v: 5,
    ...(isObj(s.settings) && {
      settings: { ...s.settings, goal: null, sex: null, age: null, height: null, daily: 'sit' },
    }),
  }),
  // Version 6 added what sync needs: edit times (0: not known), delete markers and other devices' versions.
  5: s => {
    const undated = list => (Array.isArray(list) ? list.map(r => (isObj(r) ? { ...r, updatedAt: 0 } : r)) : list);
    return {
      ...s,
      v: 6,
      ...('sessions' in s && { sessions: undated(s.sessions) }),
      ...('body' in s && { body: undated(s.body) }),
      deleted: { sessions: {}, body: {} },
      edited: { plan: 0, exercises: 0, settings: 0, versions: 0 },
      versions: {},
    };
  },
};

const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
/** @param {any} s  true for a real local calendar day as 'YYYY-MM-DD'. */
const isDate = s => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number),
    t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d;
};
/** A finite number, from a number or a numeric string; otherwise NaN. */
const toNum = x => (typeof x === 'number' ? x : typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN);
const okNum = (x, min = 0) => {
  const n = toNum(x);
  return Number.isFinite(n) && n >= min ? n : null;
};
const okInt = (x, min = 1) => {
  const n = toNum(x);
  return Number.isInteger(n) && n >= min ? n : null;
};
const okStr = x =>
  typeof x === 'string' && x.trim() !== '' ? x : typeof x === 'number' && Number.isFinite(x) ? String(x) : null;

/**
 * Version of a parsed object, or null if it doesn't carry a usable one.
 * @param {any} obj
 * @returns {number|null}
 */
const versionOf = obj => (isObj(obj) && Number.isInteger(obj.v) && obj.v >= 1 ? obj.v : null);

/**
 * Upgrades data to the current version. Throws if no path exists. Never called on newer data.
 * @param {any} obj
 * @param {Record<number, (s: any) => any>} [table]
 * @param {number} [target]
 */
function migrate(obj, table = MIGRATIONS, target = VERSION) {
  let s = obj;
  while (s.v < target) {
    const step = table[s.v];
    if (!step) throw new Error(`No migration from version ${s.v}`);
    s = step(s);
  }
  return s;
}

/** Leaves a yes-or-no mark out unless it is true. */
const onlyTrue = (o, k) => {
  if (k in o && o[k] !== true) delete o[k];
  return o;
};
/** A time in ms, or 0 when it isn't known. */
const cleanTime = x => okNum(x) ?? 0;
/** Other devices' versions of a record, cleaned like the record itself. None: no list. */
function withVersions(rec, clean) {
  if (!('versions' in rec)) return rec;
  const versions = (Array.isArray(rec.versions) ? rec.versions : []).map(clean).filter(Boolean);
  for (const x of versions) delete x.versions;
  if (versions.length) return { ...rec, versions };
  const { versions: none, ...rest } = rec;
  void none;
  return rest;
}
/* ---------- record checks: each returns the cleaned record, or null if it can't be used ---------- */

function cleanSet(x) {
  if (!Array.isArray(x) || x.length < 2) return null;
  const w = okNum(x[0]),
    r = okNum(x[1]);
  return w === null || r === null ? null : [w, r, ...x.slice(2)];
}
function cleanEntry(e, drop) {
  if (!isObj(e) || !okStr(e.ex) || !Array.isArray(e.sets)) {
    drop('entries');
    return null;
  }
  const sets = [];
  for (const x of e.sets) {
    const c = cleanSet(x);
    if (c) sets.push(c);
    else drop('sets');
  }
  return { ...e, ex: okStr(e.ex), sets };
}
function cleanSession(s, drop) {
  const c = cleanOneSession(s, drop);
  return c && withVersions(c, x => cleanOneSession(isObj(x) ? { ...x, id: c.id } : x, () => {}));
}
function cleanOneSession(s, drop) {
  if (!isObj(s) || !isDate(s.date) || (s.entries !== undefined && !Array.isArray(s.entries))) {
    drop('sessions');
    return null;
  }
  const entries = [];
  for (const e of s.entries || []) {
    const c = cleanEntry(e, drop);
    if (c) entries.push(c);
  }
  return onlyTrue(
    {
      ...s,
      id: okStr(s.id),
      name: typeof s.name === 'string' ? s.name : '',
      entries,
      updatedAt: cleanTime(s.updatedAt),
    },
    'easy',
  );
}
/** Cleans a list of sessions and gives every one a unique id. */
function cleanSessions(list, drop, taken = new Set()) {
  const out = [];
  for (const raw of list) {
    const s = cleanSession(raw, drop);
    if (!s) continue;
    let id = s.id || `s-${s.date}`,
      k = 2;
    while (taken.has(id)) id = `${s.id || `s-${s.date}`}-${k++}`;
    taken.add(id);
    out.push({ ...s, id });
  }
  return out;
}
function cleanBodyEntry(b) {
  if (!isObj(b) || !isDate(b.date)) return null;
  return {
    ...b,
    weight: okNum(b.weight, 1e-9),
    waist: okNum(b.waist, 1e-9),
    protein: b.protein === true,
    updatedAt: cleanTime(b.updatedAt),
  };
}
function cleanBody(list, drop) {
  const byDate = new Map();
  for (const b of list) {
    const c = cleanBodyEntry(b);
    if (c)
      byDate.set(
        c.date,
        withVersions(c, x => cleanBodyEntry(isObj(x) ? { ...x, date: c.date } : x)),
      );
    else drop('body');
  }
  return [...byDate.values()];
}
function cleanPlanItem(it, drop) {
  const sets = isObj(it) ? okInt(it.sets) : null,
    min = isObj(it) ? okInt(it.min) : null,
    max = isObj(it) ? okInt(it.max) : null;
  if (!isObj(it) || !okStr(it.ex) || sets === null || min === null || max === null) {
    drop('planItems');
    return null;
  }
  return { ...it, ex: okStr(it.ex), sets, min, max: Math.max(min, max) };
}
function cleanPlan(list, drop) {
  const out = [];
  for (const p of list) {
    if (!isObj(p) || !okStr(p.name) || !Array.isArray(p.items)) {
      drop('workouts');
      continue;
    }
    const items = [];
    for (const it of p.items) {
      const c = cleanPlanItem(it, drop);
      if (c) items.push(c);
    }
    out.push({ ...p, name: okStr(p.name), items });
  }
  return out;
}
/** Helper muscles: known ones, once each, without the main muscle. @param {any[]} list @param {string} muscle @returns {string[]} */
const cleanHelpers = (list, muscle) => [
  ...new Set(list.filter(m => MUSCLES.includes(m) && m !== muscle && m !== 'Other')),
];
function cleanExercises(obj, drop) {
  const out = {};
  for (const [name, e] of Object.entries(obj)) {
    if (!isObj(e) || !name.trim() || name === '__proto__') {
      drop('exercises');
      continue;
    }
    const c = {
      ...e,
      muscle: MUSCLES.includes(e.muscle) ? e.muscle : 'Other',
      type: TYPES.includes(e.type) ? e.type : 'kg',
    };
    if ('inc' in c && okNum(c.inc) === null) delete c.inc;
    else if ('inc' in c) c.inc = okNum(c.inc);
    if (Array.isArray(c.also)) c.also = cleanHelpers(c.also, c.muscle);
    else delete c.also;
    out[name] = c;
  }
  return out;
}
function cleanSettings(s, defaults) {
  const out = isObj(s) ? { ...s } : {};
  for (const k of Object.keys(defaults)) if (!(k in out)) out[k] = defaults[k];
  for (const k of ['bar', 'target', 'protein']) out[k] = okNum(out[k], 1e-9) ?? defaults[k];
  if (!ADD_WEIGHT.includes(out.addWeight)) out.addWeight = defaults.addWeight;
  for (const k of ['sound', 'awake']) out[k] = out[k] !== false;
  if (!GOALS.includes(out.goal)) out.goal = null;
  if (!SEXES.includes(out.sex)) out.sex = null;
  if (!DAILY.includes(out.daily)) out.daily = defaults.daily;
  for (const [k, [min, max]] of Object.entries(SENSIBLE)) {
    const n = okNum(out[k], min);
    out[k] = n !== null && n <= max ? n : null;
  }
  out.key = Array.isArray(out.key) ? out.key.filter(x => typeof x === 'string' && x.trim()) : [...defaults.key];
  return out;
}
/** Delete markers: a time for each id. */
const cleanMarkers = m =>
  Object.fromEntries(
    Object.entries(isObj(m) ? m : {})
      .filter(([id, at]) => id !== '__proto__' && okNum(at) !== null)
      .map(([id, at]) => [id, okNum(at)]),
  );
/** Another device's plan, exercises and settings. Only what can be used, and only the settings it names. @returns {PartVersions} */
function cleanPartVersions(v, defaults) {
  const out = {},
    ignore = () => {};
  if (!isObj(v)) return out;
  if (Array.isArray(v.plan)) out.plan = cleanPlan(v.plan, ignore);
  if (isObj(v.exercises)) out.exercises = cleanExercises(v.exercises, ignore);
  if (isObj(v.settings)) {
    const all = cleanSettings(v.settings, defaults);
    out.settings = Object.fromEntries(Object.keys(v.settings).map(k => [k, all[k]]));
  }
  return out;
}
/** The sets of a workout in progress, or undefined if any can't be read. */
function cleanDraftSets(list) {
  if (!Array.isArray(list)) return undefined;
  const sets = [];
  for (const s of list) {
    if (!isObj(s)) return undefined;
    const w = s.w === null || s.w === undefined ? null : okNum(s.w),
      r = s.r === null || s.r === undefined ? null : okNum(s.r);
    if ((s.w !== null && s.w !== undefined && w === null) || (s.r !== null && s.r !== undefined && r === null))
      return undefined;
    sets.push({ ...s, w, r, done: s.done === true });
  }
  return sets;
}
/** The workout in progress. All or nothing: a half-read draft would log wrong sets. */
function cleanDraft(d) {
  if (d === null || d === undefined) return null;
  if (!isObj(d) || !isDate(d.made) || !isDate(d.date) || typeof d.name !== 'string' || !Array.isArray(d.items))
    return undefined;
  const items = [];
  for (const it of d.items) {
    if (!isObj(it) || !okStr(it.ex) || okInt(it.min) === null || okInt(it.max) === null) return undefined;
    const sets = cleanDraftSets(it.sets),
      full = 'full' in it ? cleanDraftSets(it.full) : null;
    if (!sets || full === undefined) return undefined;
    items.push({
      ...it,
      ex: okStr(it.ex),
      min: okInt(it.min),
      max: Math.max(okInt(it.min), okInt(it.max)),
      note: typeof it.note === 'string' ? it.note : '',
      sets,
      ...(full && { full }),
    });
  }
  const out = onlyTrue({ ...d, items }, 'easy');
  // Times are only for the timer: leave out ones that make no sense instead of losing the workout.
  if (!(okNum(out.started) > 0)) delete out.started;
  if (!isObj(out.rest) || !(okNum(out.rest.from) > 0) || !(okNum(out.rest.secs) > 0)) delete out.rest;
  if ('editId' in out && !okStr(out.editId)) delete out.editId;
  else if ('editId' in out) out.editId = okStr(out.editId);
  return out;
}

/**
 * Checks a whole saved state and repairs what it safely can.
 * Missing parts are filled from `defaults` (a fresh state); records that can't be used are left out and counted.
 * Fields the app doesn't know are kept, and key order is preserved, so clean data comes back unchanged.
 * @param {any} obj
 * @param {State} defaults
 * @returns {{ ok: true, state: State, dropped: Dropped, reason?: undefined } | { ok: false, reason: string, state?: undefined, dropped?: undefined }}
 */
function normalize(obj, defaults) {
  if (!isObj(obj)) return { ok: false, reason: 'not an object' };
  if (versionOf(obj) !== VERSION) return { ok: false, reason: 'wrong version' };
  if (!Array.isArray(obj.sessions)) return { ok: false, reason: 'no sessions list' };
  /** @type {Dropped} */
  const dropped = {},
    drop = k => {
      dropped[k] = (dropped[k] || 0) + 1;
    };
  const { app, exportedAt, ...rest } = obj; // backup-file labels, not app data
  void app;
  void exportedAt;
  const draft = cleanDraft(rest.draft);
  if (draft === undefined) drop('draft');
  const state = {
    ...rest,
    v: VERSION,
    settings: cleanSettings(rest.settings, defaults.settings),
    exercises: isObj(rest.exercises) ? cleanExercises(rest.exercises, drop) : { ...defaults.exercises },
    plan: Array.isArray(rest.plan) ? cleanPlan(rest.plan, drop) : JSON.parse(JSON.stringify(defaults.plan)),
    sessions: cleanSessions(rest.sessions, drop),
    body: Array.isArray(rest.body) ? cleanBody(rest.body, drop) : [],
    draft: draft === undefined ? null : draft,
    deleted: {
      sessions: cleanMarkers(isObj(rest.deleted) && rest.deleted.sessions),
      body: cleanMarkers(isObj(rest.deleted) && rest.deleted.body),
    },
    edited: {
      plan: cleanTime(isObj(rest.edited) && rest.edited.plan),
      exercises: cleanTime(isObj(rest.edited) && rest.edited.exercises),
      settings: cleanTime(isObj(rest.edited) && rest.edited.settings),
      versions: cleanTime(isObj(rest.edited) && rest.edited.versions),
    },
    versions: cleanPartVersions(rest.versions, defaults.settings),
  };
  return { ok: true, state, dropped };
}

/**
 * Sessions from a history file. Sessions whose id is already in `existingIds` are skipped, so importing the same file twice adds nothing.
 * The rest are cleaned and given ids that don't clash.
 * @param {any} list
 * @param {string[]} existingIds
 * @returns {{ sessions: Session[], dropped: Dropped, skipped: number }}
 */
function cleanHistory(list, existingIds) {
  /** @type {Dropped} */
  const dropped = {},
    drop = k => {
      dropped[k] = (dropped[k] || 0) + 1;
    },
    have = new Set(existingIds);
  const incoming = (Array.isArray(list) ? list : []).filter(
    s => !(isObj(s) && okStr(s.id) !== null && have.has(okStr(s.id))),
  );
  return {
    sessions: cleanSessions(incoming, drop, have),
    dropped,
    skipped: (Array.isArray(list) ? list.length : 0) - incoming.length,
  };
}
/**
 * Exercise definitions from a history file.
 * @param {any} obj
 * @returns {{ exercises: Record<string, Exercise>, dropped: Dropped }}
 */
function cleanExerciseMap(obj) {
  /** @type {Dropped} */
  const dropped = {},
    drop = k => {
      dropped[k] = (dropped[k] || 0) + 1;
    };
  return { exercises: isObj(obj) ? cleanExercises(obj, drop) : {}, dropped };
}

/**
 * What kind of file this is: 'backup', 'history', 'newer' (a backup from a newer version) or null.
 * @param {any} obj
 * @returns {'backup'|'history'|'newer'|null}
 */
function fileKind(obj) {
  if (!isObj(obj)) return null;
  if (obj.format === 'gymlog-history' && Array.isArray(obj.sessions)) return 'history';
  if (obj.app !== undefined && obj.app !== 'gymlog') return null;
  const v = versionOf(obj);
  if (v === null || !Array.isArray(obj.sessions)) return null;
  return v > VERSION ? 'newer' : 'backup';
}

const NOUNS = {
  sessions: ['session', 'sessions'],
  entries: ['exercise entry', 'exercise entries'],
  sets: ['set', 'sets'],
  body: ['body entry', 'body entries'],
  workouts: ['workout', 'workouts'],
  planItems: ['plan exercise', 'plan exercises'],
  exercises: ['exercise', 'exercises'],
  draft: ['workout in progress', 'workout in progress'],
};
/** @param {Dropped} [dropped] */
const droppedCount = dropped => Object.values(dropped || {}).reduce((a, n) => a + n, 0);
/**
 * "2 sessions and 1 set", for messages.
 * @param {Dropped} [dropped]
 */
function describeDropped(dropped) {
  const d = dropped || {},
    order = [...Object.keys(NOUNS), ...Object.keys(d).filter(k => !NOUNS[k])]; // biggest things first
  const parts = order
    .filter(k => d[k] > 0)
    .map(k => (k === 'draft' ? 'the workout in progress' : `${d[k]} ${NOUNS[k] ? NOUNS[k][d[k] === 1 ? 0 : 1] : k}`));
  return parts.length <= 1 ? parts.join('') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
}

export {
  VERSION,
  MUSCLES,
  SENSIBLE,
  MIGRATIONS,
  migrate,
  normalize,
  cleanHistory,
  cleanExerciseMap,
  cleanHelpers,
  fileKind,
  versionOf,
  isDate,
  droppedCount,
  describeDropped,
};
