// @ts-check
/* Earlier versions of the data, kept in IndexedDB (more room than localStorage).
   Two kinds: 'auto' (one a day, newest 10 kept) and 'event' (before a restore, erase, import or update; newest 5 kept).
   Every call resolves even when IndexedDB is missing or fails: snapshots are a safety net, never a reason for the app to stop. */

export const Snapshots = (() => {
  const DB = 'gymlog',
    STORE = 'snapshots',
    KEEP = { auto: 10, event: 5 };
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      let req;
      try {
        req = window.indexedDB && indexedDB.open(DB, 1);
      } catch (e) {
        reject(e);
        return;
      }
      if (!req) {
        reject(new Error('IndexedDB is not available'));
        return;
      }
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB failed to open'));
      req.onblocked = () => reject(new Error('IndexedDB is blocked'));
    });
    dbp.catch(() => {});
    return dbp;
  }
  const done = req =>
    new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  async function tx(mode, fn) {
    const db = await open(),
      t = db.transaction(STORE, mode),
      out = await fn(t.objectStore(STORE));
    await new Promise((resolve, reject) => {
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
    return out;
  }

  /** True when snapshots can be stored in this browser. */
  async function available() {
    try {
      await open();
      return true;
    } catch (e) {
      return false;
    }
  }

  /** Stores a copy. `data` is the exact saved text. Resolves to the new id, or null if it couldn't be stored. */
  async function add({ kind, reason, data, sessions, at }) {
    try {
      const id = await tx('readwrite', store => done(store.add({ kind, reason, data, sessions, at })));
      await prune();
      return id;
    } catch (e) {
      return null;
    }
  }
  /** All copies, newest first, without their data. */
  async function list() {
    try {
      const all = await tx('readonly', store => done(store.getAll()));
      return all
        .map(({ data, ...meta }) => ({ ...meta, size: data.length }))
        .sort((a, b) => b.at - a.at || b.id - a.id);
    } catch (e) {
      return null;
    }
  }
  /** One copy, with its data, or null. */
  async function get(id) {
    try {
      return (await tx('readonly', store => done(store.get(id)))) || null;
    } catch (e) {
      return null;
    }
  }
  /** Removes every copy. False when that failed. */
  async function clear() {
    try {
      await tx('readwrite', store => done(store.clear()));
      return true;
    } catch (e) {
      return false;
    }
  }
  async function prune() {
    const all = await list();
    if (!all) return;
    const extra = [];
    for (const kind of Object.keys(KEEP)) extra.push(...all.filter(s => s.kind === kind).slice(KEEP[kind]));
    if (extra.length)
      await tx('readwrite', store => {
        for (const s of extra) store.delete(s.id);
      });
  }

  return { available, add, list, get, clear };
})();
