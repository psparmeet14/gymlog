// @ts-check
/* Automatic backup: when to sync, and with which account. What a sync does is decided in src/core/sync.js; src/firebase.js talks to the account
   and is loaded only once somebody signs in. Nothing here runs, and nothing leaves the device, while nobody is signed in.
   `gymlog.sync` (localStorage) remembers the account, what was last agreed on with it, and how the last sync went. It is never part of a backup. */
import * as store from './store.js';
import { S } from './store.js';
import { SyncError, emptyBase, changes, syncRound } from './core/sync.js';
import { FIREBASE } from './firebase-config.js';
import { now } from './clock.js';
/** @import { Device, News } from './core/sync.js' */
/** @import { Session } from './firebase.js' */
/**
 * @typedef {{
 *   ready: () => Promise<void>,
 *   merging: () => () => void,
 *   status: () => void,
 *   done: (news: News, first: boolean) => void,
 *   signedOut: () => void,
 * }} Hooks  What the screens do. `ready`: resolves when the data may change under them. `merging`: called just before it does, and gives back what to do right after.
 *   `signedOut`: the account no longer lets this device in.
 */

export const SYNC_KEY = 'gymlog.sync';
const SECOND = 1000,
  MINUTE = 60 * SECOND;
const SOON = 3 * SECOND; // after a change, so a few in a row are sent together
const LONGEST = 15 * MINUTE; // between tries while it doesn't work
/** What only the person or a new version of the app can solve. Trying again by itself wouldn't help. */
const STUCK = ['signin', 'newer', 'refused', 'full'];

/** @type {Hooks} */
let hooks;
/** The round that is running, which resolves to why it failed or null, and a way to end it. @type {Promise<string|null>|null} */
let running = null;
let halt = () => {};
/** @type {any} */
let timer = null;
let tries = 0,
  paused = false;

/** Whether this copy of the app has somewhere to sync to. */
export const isOffered = () => FIREBASE.apiKey !== '';

/* ---------- what this device remembers ---------- */
/** @typedef {{ session?: Session|null, uid?: string, email?: string, base?: any, since?: string|null, syncedAt?: number|null, problem?: string|null }} Saved */
/** @returns {Saved} */
function read() {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY)) || {};
  } catch (e) {
    return {};
  }
}
/** @param {Saved} patch */
function write(patch) {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify({ ...read(), ...patch }));
  } catch (e) {
    throw new SyncError('full');
  }
}
/** The same, where failing to remember it does no harm. @param {Saved} patch */
function note(patch) {
  try {
    write(patch);
  } catch (e) {
    /* storage is full: saving the log says so */
  }
}
/** `linked`: the log belongs to an account, signed in or not. `problem`: why the last sync failed, or null. */
export function status() {
  const s = read();
  return {
    on: !!s.session,
    linked: !!s.uid,
    email: s.email || '',
    syncedAt: s.syncedAt || null,
    problem: s.problem || null,
    busy: !!running,
  };
}

/* ---------- running ---------- */
/** @param {number} ms */
function soon(ms) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}
/** One tab at a time. `fn` gets false when another one is busy and `wait` isn't set. @template T @param {boolean} wait @param {(free: boolean) => Promise<T>} fn @returns {Promise<T>} */
const alone = (wait, fn) =>
  navigator.locks
    ? navigator.locks.request(SYNC_KEY, { ifAvailable: !wait }, lock => fn(wait || lock !== null))
    : fn(true);

/** Syncs now, if somebody is signed in. Never fails: status() says how it went. */
export async function syncNow() {
  clearTimeout(timer);
  timer = null;
  if (!isOffered() || paused || !store.canSync() || !read().session) return;
  if (running) return soon(SOON);
  await run();
}
/** Resolves to why it didn't work, or null. 'tab': another tab is syncing. */
async function run() {
  running = alone(false, async free => {
    if (free) return round();
    soon(5 * SECOND);
    return 'tab';
  });
  hooks.status();
  const problem = await running;
  running = null;
  hooks.status();
  return problem;
}
/** Syncs one last time before the log is removed from this device. `problem`: why that didn't work, or null. `left`: what the account doesn't have. */
export async function syncLast() {
  while (running) await running; // it may have begun before the last change
  clearTimeout(timer);
  const problem = read().session ? await run() : 'signin';
  store.catchUp();
  return { problem, left: changes(S, read().base || emptyBase()) };
}
async function round() {
  const { uid } = read().session || {},
    first = !(read().base && read().base.profile),
    halted = new Promise((_, stop) => (halt = () => stop(new SyncError('stopped'))));
  halted.catch(() => {});
  /** Signed out or erased meanwhile, here or in another tab: nothing more may be sent or saved. */
  const check = () => {
    const { session } = read();
    if (!uid || paused || !session || session.uid !== uid) throw new SyncError('stopped');
  };
  /** @type {Device} */
  const device = {
    state() {
      check();
      store.catchUp();
      return S;
    },
    memo() {
      const { base, since } = read();
      return { base: base || emptyBase(), since: since || null };
    },
    now,
    ready: () => Promise.race([hooks.ready(), halted]),
    keep: (copy, joining) => store.keepCopy(joining ? 'Before the first sync' : 'Changes replaced by newer ones', copy),
    apply(state, memo, news) {
      check();
      const redraw = news && JSON.stringify(state) !== JSON.stringify(S) ? hooks.merging() : () => {};
      if (!store.saveSynced(state)) throw new SyncError('full');
      redraw();
      write(memo);
    },
  };
  try {
    const news = await syncRound(device, await backend());
    tries = 0;
    note({ syncedAt: now(), problem: null });
    hooks.done(news, first);
    return null;
  } catch (e) {
    return failed(e);
  }
}
/** @param {any} e @returns {string} its code */
function failed(e) {
  const code = e instanceof SyncError ? e.code : 'other';
  if (code === 'stopped') return code;
  if (code === 'other') console.warn('Gymlog sync:', e);
  note({ problem: code, ...(code === 'signin' && { session: null }) });
  if (code === 'signin') hooks.signedOut();
  else if (code === 'quota') soon(60 * MINUTE);
  else if (!STUCK.includes(code)) soon(Math.min(30 * SECOND * 2 ** tries++, LONGEST));
  return code;
}
/** The account's side, for the session that is saved. */
const backend = async () =>
  (await load())(read().session, session => {
    if (read().session) write({ session });
  });
async function load() {
  try {
    return (await import('./firebase.js')).firebase;
  } catch (e) {
    throw new SyncError('offline');
  }
}

/** Starts syncing by itself: now, after changes, and whenever the app or the network comes back. @param {Hooks} what */
export function startSync(what) {
  hooks = what;
  if (!isOffered()) return;
  // The log this device had is gone. What is here now isn't a change to it, so it is joined with the account's as if for the first time.
  const startOver = () => read().uid && note({ base: emptyBase(), since: null });
  if (!store.hadLog) startOver();
  store.onChange(change => {
    if (change === 'recovered') startOver();
    if (change === 'changed' || change === 'recovered') soon(SOON);
  });
  window.addEventListener('online', syncNow);
  window.addEventListener('storage', e => {
    if (e.key === SYNC_KEY) hooks.status();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' || timer) syncNow(); // leaving: send what is waiting before the phone sleeps
  });
  syncNow();
}

/* ---------- the account ---------- */
/**
 * Signs in, or creates an account, and starts syncing. Fails with a SyncError. False when the person said no to `sameLog`.
 * @param {string} email @param {string} password @param {boolean} isNew
 * @param {(other: string) => Promise<boolean>} sameLog  asked when this log was kept in another account: should it go into this one too?
 */
export async function signIn(email, password, isNew, sameLog) {
  const session = await (await load())(null, () => {}).signIn(email, password, isNew);
  const was = read(),
    moved = was.uid !== session.uid,
    empty = !S.sessions.length && !S.body.length;
  if (was.uid && moved && was.email !== session.email && !empty && !(await sameLog(was.email))) return false;
  write({
    session,
    uid: session.uid,
    email: session.email,
    problem: null,
    ...(moved && { base: emptyBase(), since: null, syncedAt: null }),
  });
  tries = 0;
  syncNow();
  return true;
}
/** @param {string} email */
export const resetPassword = async email => (await load())(null, () => {}).resetPassword(email);
/** Stops syncing. What was agreed on with the account is remembered, so signing in again carries on from there. */
export function signOut() {
  halt();
  clearTimeout(timer);
  note({ session: null, problem: null });
  hooks.status();
}
/** Stops syncing and forgets the account. */
export function forget() {
  halt();
  clearTimeout(timer);
  localStorage.removeItem(SYNC_KEY);
  hooks.status();
}
/** Deletes everything in the account, then the account. The log on this device stays. Fails with a SyncError. @param {string} password */
export async function deleteAccount(password) {
  paused = true;
  halt();
  await running;
  try {
    await alone(true, async () => (await backend()).deleteAccount(password));
    forget();
  } finally {
    paused = false;
  }
}
