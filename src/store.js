// @ts-check
/* Saved data: load, save, earlier versions (snapshots), kept-aside unreadable data and backup bookkeeping.
   No screen code here: the UI subscribes with onChange() and asks the person anything that needs asking. */
import * as GymlogData from './core/data.js';
import { fresh } from './core/defaults.js';
import { iso, dayDiff } from './core/dates.js';
import { indexSessions } from './core/analysis.js';
import { contents, stamp } from './core/sync.js';
import { Snapshots } from './snapshots.js';
import { today, now } from './clock.js';
/** @import { State, Dropped } from './core/data.js' */
/**
 * @typedef {{ kind: 'damaged'|'partial'|'newer', raw: string, version?: number, repaired?: State, dropped?: Dropped }} Recovery
 *   Why the saved data couldn't be used, with the saved text itself.
 * @typedef {{ id: number, kind: 'auto'|'event', reason: string, data: string, sessions: number, at: number }} Snapshot
 */

export const KEY = 'gymlog.v1'; // the data itself (the name is fixed; the data's version is inside it)
export const META_KEY = 'gymlog.meta'; // backup and snapshot bookkeeping; never part of a backup
export const RESCUE = 'gymlog.rescue.'; // + time: saved text the app couldn't use, kept untouched
const RESCUE_KEEP = 3;

/* ---------- state ---------- */
/** The log. Replace it with setState(); change it in place and then call save() or commit(). */
export let S = fresh();
/** Why the saved data couldn't be used, or null. Nothing is saved while it is set. @type {Recovery|null} */
export let recovery = null;
/** Earlier versions, newest first (null until loaded). @type {Snapshot[]|null} */
export let snaps = null;
/** Whether earlier versions can be kept in this browser (null until known). @type {boolean|null} */
export let snapsOk = null;
/** Whether the browser has agreed to keep the data (null until known). @type {boolean|null} */
export let persisted = null;
/** False when this device had no saved log when the app started. */
export let hadLog = true;
let _idx = null,
  holdSaves = false;
/** What the log looked like when it was last saved, to see what changed since; and the exact text. */
let known = contents(S),
  lastRaw = null;
const listeners = new Set();
/** @typedef {'snaps'|'storage'|'saveFailed'|'changed'|'replaced'|'recovered'|'cleared'} Change  'changed': something that syncs was saved. 'recovered': the recovery screen was left, with other data. 'replaced': another tab saved, and this one took it over. 'cleared': everything was removed from this device. */
/** Calls fn with what happened. @param {(what: Change) => void} fn */
export const onChange = fn => listeners.add(fn);
const emit = what => {
  for (const fn of listeners) fn(what);
};

/** @param {State} state */
export function setState(state) {
  S = state;
  _idx = null;
}
/** Sessions sorted, by exercise and by day; cached until the next commit(). */
export function index() {
  return _idx || (_idx = indexSessions(S.sessions));
}
export function clearRecovery() {
  recovery = null;
  emit('recovered');
}
/** Starts from other data as it is: nothing in it counts as changed now, and nothing that is gone as deleted. Save it afterwards. @param {State} state */
export function startFrom(state) {
  setState(state);
  known = contents(state);
}

/**
 * Removes everything from this device: the log, its earlier versions, text that couldn't be read and the bookkeeping. Nothing counts as deleted.
 * False when the earlier versions are still there.
 */
export async function clearDevice() {
  for (const k of [KEY, META_KEY, ...rescueKeys()]) localStorage.removeItem(k); // first, so that saving keeps no copy of it
  startFrom(fresh());
  save(); // an empty log rather than none: other tabs take it over instead of putting theirs back
  emit('cleared');
  const gone = await Snapshots.clear();
  await refreshSnaps();
  return gone || !snapsOk;
}

/* ---------- bookkeeping kept beside the data: last backup, last daily snapshot, last reminder ---------- */
export function readMeta() {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY));
    return m && typeof m === 'object' ? m : {};
  } catch (e) {
    return {};
  }
}
export function writeMeta(patch) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify({ ...readMeta(), ...patch }));
  } catch (e) {
    /* not worth stopping for */
  }
}

/* ---------- saved text the app can't use is copied aside before anything could replace it ---------- */
export function rescueKeys() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(RESCUE)) out.push(k);
    }
  } catch (e) {
    /* blocked */
  }
  return out.sort((a, b) => Number(b.slice(RESCUE.length)) - Number(a.slice(RESCUE.length))); // newest first
}
export const rescued = raw => rescueKeys().some(k => localStorage.getItem(k) === raw);
export const readRescue = k => localStorage.getItem(k);
export const removeRescue = k => localStorage.removeItem(k);
function keepRescue(raw) {
  try {
    if (rescued(raw)) return;
    localStorage.setItem(RESCUE + now(), raw);
    for (const k of rescueKeys().slice(RESCUE_KEEP)) localStorage.removeItem(k);
  } catch (e) {
    /* storage full: the recovery screen still offers a download, and leaving it asks first */
  }
}

/**
 * Reads the saved data. It never writes the data key: anything it can't use completely goes to the recovery screen untouched.
 * @returns {{ state: State, recovery?: Recovery, migratedFrom?: string }}
 */
export function load() {
  let raw;
  try {
    raw = localStorage.getItem(KEY);
  } catch (e) {
    return { state: fresh() };
  } // storage blocked: save() will say so
  lastRaw = raw;
  if (raw === null) return { state: fresh() };
  const fail = (kind, extra) => {
    keepRescue(raw);
    return { state: fresh(), recovery: { kind, raw, ...extra } };
  };
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    return fail('damaged');
  }
  const v = GymlogData.versionOf(obj);
  if (v === null) return fail('damaged');
  if (v > GymlogData.VERSION) return fail('newer', { version: v });
  let migratedFrom = null;
  if (v < GymlogData.VERSION) {
    try {
      obj = GymlogData.migrate(obj);
      migratedFrom = raw;
    } catch (e) {
      return fail('damaged');
    }
  }
  const r = GymlogData.normalize(obj, fresh());
  if (!r.ok) return fail('damaged');
  if (GymlogData.droppedCount(r.dropped)) return fail('partial', { repaired: r.state, dropped: r.dropped });
  return { state: r.state, migratedFrom };
}

/** Loads the saved data and starts the snapshot store. Older data is kept as a snapshot before it is saved in the new shape. */
export function start() {
  const boot = load();
  hadLog = lastRaw !== null;
  startFrom(boot.state);
  recovery = boot.recovery || null;
  Snapshots.available().then(ok => {
    snapsOk = ok;
    return refreshSnaps();
  });
  checkStorage();
  window.addEventListener('storage', e => {
    if (e.key === KEY) catchUp();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') catchUp(); // a tab that was asleep may have missed it
  });
  if (boot.migratedFrom) {
    holdSaves = true;
    keepSnapshot('event', 'Before update', boot.migratedFrom).finally(() => {
      writeMeta({ snapDay: today() });
      holdSaves = false;
      save();
      emit('changed');
    });
  }
}

export function save() {
  if (recovery) return; // the recovery screen decides what happens to the saved data
  if (holdSaves) return; // a copy is being taken first; saved right after
  const done = stamp(known, S, now());
  if (done.changed) Object.assign(S, done.dated);
  known = done.contents;
  write();
  if (done.changed) emit('changed');
}
/** Writes the data to the device. False when that failed. */
function write() {
  const next = JSON.stringify(S);
  let prev = null;
  try {
    prev = localStorage.getItem(KEY);
  } catch (e) {
    /* blocked: setItem reports it */
  }
  if (prev === next) return true;
  dailySnapshot(prev);
  try {
    localStorage.setItem(KEY, next);
  } catch (e) {
    emit('saveFailed');
    return false;
  }
  lastRaw = next;
  return true;
}
/** False while the saved data can't be used, or a copy of it is being taken. */
export const canSync = () => !recovery && !holdSaves;
/** Saves what sync made of the data. The times in it stay as they are. False when it couldn't be saved. @param {State} state */
export function saveSynced(state) {
  startFrom(state);
  return write();
}
/** Takes over what another tab saved since this one last read or saved, so that this tab's older data never passes for a change. */
export function catchUp() {
  if (recovery || holdSaves) return;
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch (e) {
    /* blocked */
  }
  if (raw === null || raw === lastRaw) return;
  const other = load();
  startFrom(other.state);
  recovery = other.recovery || null; // as when a tab with a newer version of the app saved it
  emit('replaced');
}
/** Saves after a change to sessions or exercises (clears the cached index). */
export function commit() {
  _idx = null;
  save();
}

/* ---------- earlier versions ---------- */
const countSessions = raw => {
  try {
    return JSON.parse(raw).sessions.length;
  } catch (e) {
    return 0;
  }
};
function keepSnapshot(kind, reason, raw) {
  return Snapshots.add({ kind, reason, data: raw, sessions: countSessions(raw), at: now() }).then(id => {
    refreshSnaps();
    return id;
  });
}
/** On the first change of each day, keep the data as it was before it. Changes to the workout in progress alone don't count. */
function dailySnapshot(prev) {
  if (!prev || snapsOk === false) return;
  const day = today();
  if (readMeta().snapDay === day) return;
  let p;
  try {
    p = JSON.parse(prev);
  } catch (e) {
    return;
  }
  if (JSON.stringify({ ...p, draft: null }) === JSON.stringify({ ...S, draft: null })) return;
  writeMeta({ snapDay: day });
  keepSnapshot('auto', 'Daily copy', prev);
}
/** Keeps the saved data before something replaces it. Resolves once the copy is stored, or couldn't be. @param {string} reason */
export async function snapshotNow(reason) {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch (e) {
    /* blocked */
  }
  if (raw === null) return null;
  writeMeta({ snapDay: today() });
  return keepSnapshot('event', reason, raw);
}
/** Keeps a copy of data that isn't (only) what is saved here, before sync replaces something. False when it couldn't be stored. @param {string} reason @param {State} state */
export const keepCopy = async (reason, state) => (await keepSnapshot('event', reason, JSON.stringify(state))) !== null;
export async function refreshSnaps() {
  const list = await Snapshots.list();
  if (list === null) snapsOk = false;
  snaps = list || [];
  emit('snaps');
}
export const getSnapshot = id => Snapshots.get(id);

/* ---------- backups ---------- */
export const NOT_GYMLOG = "This file isn't a Gymlog backup, so nothing was changed.";
/**
 * A parsed backup as clean current-version data, or why it can't be used.
 * @param {any} obj
 * @returns {{ ok: true, state: State, dropped: Dropped, message?: undefined } | { ok: false, message: string, state?: undefined, dropped?: undefined }}
 */
export function readBackup(obj) {
  const kind = GymlogData.fileKind(obj);
  if (kind === 'newer')
    return {
      ok: false,
      message: 'This backup was made by a newer version of Gymlog. Reload the app to update it, then try again.',
    };
  if (kind !== 'backup') return { ok: false, message: NOT_GYMLOG };
  let o = obj;
  try {
    if (o.v < GymlogData.VERSION) o = GymlogData.migrate(o);
  } catch (e) {
    return { ok: false, message: NOT_GYMLOG };
  }
  const r = GymlogData.normalize(o, fresh());
  return r.ok ? { ok: true, state: r.state, dropped: r.dropped } : { ok: false, message: NOT_GYMLOG };
}
/** Sessions and exercises from a history file that aren't in the log yet, cleaned. @param {any} obj */
export function readHistory(obj) {
  const h = GymlogData.cleanHistory(
      obj.sessions,
      S.sessions.map(s => s.id),
    ),
    ex = GymlogData.cleanExerciseMap(obj.exercises);
  return { sessions: h.sessions, exercises: ex.exercises, dropped: { ...h.dropped, ...ex.dropped } };
}
/**
 * Adds what readHistory() found. A workout in progress with nothing ticked is dropped so it is rebuilt with the new history.
 * @param {ReturnType<typeof readHistory>} h
 * @param {(d: import('./core/data.js').Draft) => number} doneCount
 */
export function addHistory(h, doneCount) {
  S.sessions.push(...h.sessions);
  for (const [name, e] of Object.entries(h.exercises)) if (!S.exercises[name]) S.exercises[name] = e;
  S.draft = S.draft && doneCount(S.draft) ? S.draft : null;
  commit();
}
/** The backup file for the current data. */
export const backupText = () => JSON.stringify({ app: 'gymlog', exportedAt: new Date(now()).toISOString(), ...S });
export const markBackedUp = () => writeMeta({ lastBackupAt: now(), sessionsAtBackup: S.sessions.length });
/** When the last backup was ({ at: ms or null }) and how many sessions were added since. */
export function backupInfo() {
  const m = readMeta(),
    n = S.sessions.length;
  return { at: m.lastBackupAt || null, since: m.lastBackupAt ? Math.max(0, n - (m.sessionsAtBackup || 0)) : n };
}
/** After a workout: suggest a backup when the last one is at least a week old and there's something new. At most once a day. */
export function wantsBackupReminder() {
  const b = backupInfo(),
    t = today();
  if (!b.since || readMeta().reminderDay === t) return false;
  const first = index().sorted[0],
    since = b.at ? iso(new Date(b.at)) : first ? first.date : t;
  return dayDiff(since, t) >= 7;
}
export const markReminded = () => writeMeta({ reminderDay: today() });

/* ---------- storage status ---------- */
/** Asks the browser to keep the data even when space runs low. Sets `persisted` and reports 'storage'. */
export async function checkStorage() {
  let kept = false;
  try {
    if (navigator.storage && navigator.storage.persisted)
      kept = (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch (e) {
    /* unsupported */
  }
  persisted = kept;
  emit('storage');
}
export { Snapshots };
